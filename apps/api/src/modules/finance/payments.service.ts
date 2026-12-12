import { Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types } from 'mongoose';
import { DomainError, NotFoundError } from '../../common/errors';
import { DEFAULT_LIMIT, keyset, Page, toPage } from '../../common/pagination';
import { currentShopId, currentUserId } from '../../common/tenant';
import { withTransaction } from '../../database/transaction';
import { ShopCustomer } from '../customers/shop-customer.schema';
import { IdempotencyService } from '../platform/idempotency.service';
import { OutboxService } from '../platform/outbox.service';
import { Shop } from '../shops/shop.schema';
import { AllocationService } from './allocation.service';
import { ListPaymentsQuery, RecordPaymentDto } from './dto';
import { LedgerService } from './ledger.service';
import { nextNumber } from './numbering';
import { Payment } from './payment.schema';
import { paymentView } from './views';

export interface PaymentResult {
  payment: ReturnType<typeof paymentView>;
  customer: { id: string; balance: number };
}

@Injectable()
export class PaymentsService {
  constructor(
    @InjectModel(Payment.name) private readonly payments: Model<Payment>,
    @InjectModel(ShopCustomer.name) private readonly customers: Model<ShopCustomer>,
    @InjectModel(Shop.name) private readonly shops: Model<Shop>,
    @InjectConnection() private readonly connection: Connection,
    private readonly ledger: LedgerService,
    private readonly allocation: AllocationService,
    private readonly idempotency: IdempotencyService,
    private readonly outbox: OutboxService,
  ) {}

  /**
   * Records cash received (D1) and pays off the oldest dues first (D2).
   * Paying more than is owed is allowed; the rest is kept as advance credit.
   */
  record(dto: RecordPaymentDto, idempotencyKey: string | undefined): Promise<PaymentResult> {
    const shopId = currentShopId();
    const userId = currentUserId();
    return this.idempotency.execute(idempotencyKey, dto, async (session) => {
      const customerId = new Types.ObjectId(dto.customerId);
      if (!(await this.customers.exists({ shopId, _id: customerId }).session(session))) {
        throw new NotFoundError('Customer');
      }
      const receiptNo = await nextNumber(this.shops, session, shopId, 'receiptSeq', 'RCP');
      const paymentId = new Types.ObjectId();
      const posted = await this.ledger.post(session, {
        shopId,
        customerId,
        type: 'PAYMENT',
        amount: -dto.amount,
        refType: 'payment',
        refId: paymentId,
        createdBy: userId,
        memo: receiptNo,
        touch: 'payment',
      });
      const { allocations, leftover } = await this.allocation.allocate(session, shopId, customerId, dto.amount);
      const [payment] = await this.payments.create(
        [
          {
            _id: paymentId,
            shopId,
            shopCustomerId: customerId,
            receiptNo,
            amount: dto.amount,
            method: 'cash',
            reference: dto.reference,
            note: dto.note,
            allocations,
            unallocated: leftover,
            receivedAt: new Date(),
            recordedBy: userId,
            ledgerEntryId: posted.entry._id,
          },
        ],
        { session },
      );
      await this.outbox.add(session, shopId, 'payment.recorded', paymentId, {
        paymentId: paymentId.toString(),
        receiptNo,
        customerId: customerId.toString(),
        amount: dto.amount,
        balanceAfter: posted.balanceAfter,
      });
      return {
        payment: paymentView(payment.toObject()),
        customer: { id: customerId.toString(), balance: posted.balanceAfter },
      };
    });
  }

  /** Reverses a payment entered by mistake. The documents it paid become due again (newest first). */
  void(paymentId: Types.ObjectId, reason: string): Promise<PaymentResult> {
    const shopId = currentShopId();
    const userId = currentUserId();
    return withTransaction(this.connection, async (session) => {
      const payment = await this.payments.findOne({ shopId, _id: paymentId }).session(session);
      if (!payment) throw new NotFoundError('Payment');
      if (payment.status === 'void') throw new DomainError('ALREADY_VOID', 'This payment is already cancelled');

      const posted = await this.ledger.post(session, {
        shopId,
        customerId: payment.shopCustomerId,
        type: 'PAYMENT_VOID',
        amount: payment.amount,
        refType: 'payment',
        refId: payment._id,
        reversesEntryId: payment.ledgerEntryId,
        createdBy: userId,
        memo: `${payment.receiptNo} cancelled: ${reason}`.slice(0, 300),
      });
      await this.allocation.release(session, shopId, payment.shopCustomerId, payment.amount, posted.advanceBefore);

      payment.set({ status: 'void', voidedAt: new Date(), voidedBy: userId, voidReason: reason });
      await payment.save({ session });
      await this.outbox.add(session, shopId, 'payment.voided', payment._id, {
        paymentId: payment._id.toString(),
        receiptNo: payment.receiptNo,
        customerId: payment.shopCustomerId.toString(),
        amount: payment.amount,
        reason,
        balanceAfter: posted.balanceAfter,
      });
      return {
        payment: paymentView(payment.toObject()),
        customer: { id: payment.shopCustomerId.toString(), balance: posted.balanceAfter },
      };
    });
  }

  async list(query: ListPaymentsQuery): Promise<Page<ReturnType<typeof paymentView>>> {
    const shopId = currentShopId();
    const limit = query.limit ?? DEFAULT_LIMIT;
    const { filter: cursorFilter, sort } = keyset('receivedAt', -1, query.cursor);
    const filter: Record<string, unknown> = { shopId };
    if (query.customerId) filter.shopCustomerId = new Types.ObjectId(query.customerId);
    if (query.status) filter.status = query.status;
    if (query.from || query.to) {
      filter.receivedAt = {
        ...(query.from ? { $gte: new Date(query.from) } : {}),
        ...(query.to ? { $lt: new Date(query.to) } : {}),
      };
    }
    const rows = await this.payments
      .find(query.cursor ? { ...filter, $and: [cursorFilter] } : filter)
      .sort(sort)
      .limit(limit + 1)
      .lean();
    return toPage(rows, limit, 'receivedAt', paymentView);
  }

  async get(paymentId: Types.ObjectId) {
    const payment = await this.payments.findOne({ shopId: currentShopId(), _id: paymentId }).lean();
    if (!payment) throw new NotFoundError('Payment');
    return paymentView(payment);
  }
}
