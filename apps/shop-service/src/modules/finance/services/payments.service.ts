import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';
import { SHOP_EVENTS } from '@halkhata/shared';
import {
  currentShopId,
  currentUserId,
  DEFAULT_LIMIT,
  DomainError,
  NotFoundError,
  Page,
  toPage,
  withTransaction,
} from '@halkhata/server-core';
import { CustomerRepository } from '../../customers/repositories/customer.repository';
import { OutboxRepository } from '../../events/shop-outbox';
import { IdempotencyService } from '../../platform/services/idempotency.service';
import { ListPaymentsQuery, RecordPaymentDto } from '../dto';
import { PaymentRepository } from '../repositories/payment.repository';
import { paymentView } from '../views';
import { AllocationService } from './allocation.service';
import { LedgerService } from './ledger.service';
import { NumberingService } from './numbering.service';

export interface PaymentResult {
  payment: ReturnType<typeof paymentView>;
  customer: { id: string; balance: number };
}

@Injectable()
export class PaymentsService {
  constructor(
    private readonly payments: PaymentRepository,
    private readonly customers: CustomerRepository,
    private readonly numbering: NumberingService,
    private readonly ledger: LedgerService,
    private readonly allocation: AllocationService,
    private readonly idempotency: IdempotencyService,
    private readonly outbox: OutboxRepository,
    @InjectConnection() private readonly connection: Connection,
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
      if (!(await this.customers.exists(shopId, customerId, session))) throw new NotFoundError('Customer');

      const receiptNo = await this.numbering.next(session, shopId, 'receiptSeq', 'RCP');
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
      const payment = await this.payments.create(session, {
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
      });
      await this.outbox.add(session, {
        type: SHOP_EVENTS.paymentRecorded,
        shopId,
        aggregateId: paymentId,
        payload: {
          paymentId: paymentId.toString(),
          receiptNo,
          customerId: customerId.toString(),
          amount: dto.amount,
          balanceAfter: posted.balanceAfter,
        },
      });
      return {
        payment: paymentView(payment),
        customer: { id: customerId.toString(), balance: posted.balanceAfter },
      };
    });
  }

  /** Reverses a payment entered by mistake. The documents it paid become due again (newest first). */
  void(paymentId: Types.ObjectId, reason: string): Promise<PaymentResult> {
    const shopId = currentShopId();
    const userId = currentUserId();
    return withTransaction(this.connection, async (session) => {
      const payment = await this.payments.findById(shopId, paymentId, session);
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

      const voided = await this.payments.markVoid(session, shopId, payment._id, userId, reason);
      if (!voided) throw new NotFoundError('Payment');
      await this.outbox.add(session, {
        type: SHOP_EVENTS.paymentVoided,
        shopId,
        aggregateId: payment._id,
        payload: {
          paymentId: payment._id.toString(),
          receiptNo: payment.receiptNo,
          customerId: payment.shopCustomerId.toString(),
          amount: payment.amount,
          reason,
          balanceAfter: posted.balanceAfter,
        },
      });
      return {
        payment: paymentView(voided),
        customer: { id: payment.shopCustomerId.toString(), balance: posted.balanceAfter },
      };
    });
  }

  async list(query: ListPaymentsQuery, shopId = currentShopId()): Promise<Page<ReturnType<typeof paymentView>>> {
    const limit = query.limit ?? DEFAULT_LIMIT;
    const rows = await this.payments.list(shopId, {
      customerId: query.customerId ? new Types.ObjectId(query.customerId) : undefined,
      status: query.status,
      from: query.from ? new Date(query.from) : undefined,
      to: query.to ? new Date(query.to) : undefined,
      cursor: query.cursor,
      limit,
    });
    return toPage(rows, limit, 'receivedAt', paymentView);
  }

  async get(paymentId: Types.ObjectId) {
    const payment = await this.payments.findById(currentShopId(), paymentId);
    if (!payment) throw new NotFoundError('Payment');
    return paymentView(payment);
  }
}
