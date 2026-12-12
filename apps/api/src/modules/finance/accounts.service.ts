import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { NotFoundError } from '../../common/errors';
import { DEFAULT_LIMIT, keyset, toPage } from '../../common/pagination';
import { currentShopId, currentUserId } from '../../common/tenant';
import { ShopCustomer } from '../customers/shop-customer.schema';
import { IdempotencyService } from '../platform/idempotency.service';
import { OutboxService } from '../platform/outbox.service';
import { AllocationService } from './allocation.service';
import { CreateAdjustmentDto, LedgerQuery } from './dto';
import { InvoicesService } from './invoices.service';
import { LedgerEntry } from './ledger-entry.schema';
import { LedgerService } from './ledger.service';
import { ReconciliationService } from './reconciliation.service';
import { ledgerEntryView } from './views';

/** Per-customer account operations: statement, manual adjustments, reconciliation. */
@Injectable()
export class AccountsService {
  constructor(
    @InjectModel(LedgerEntry.name) private readonly entries: Model<LedgerEntry>,
    @InjectModel(ShopCustomer.name) private readonly customers: Model<ShopCustomer>,
    private readonly ledger: LedgerService,
    private readonly allocation: AllocationService,
    private readonly invoices: InvoicesService,
    private readonly reconciliation: ReconciliationService,
    private readonly idempotency: IdempotencyService,
    private readonly outbox: OutboxService,
  ) {}

  /** The customer's statement, newest entry first. */
  async statement(customerId: Types.ObjectId, query: LedgerQuery) {
    const shopId = currentShopId();
    const customer = await this.customers.findOne({ shopId, _id: customerId }).select('displayName balance').lean();
    if (!customer) throw new NotFoundError('Customer');
    const limit = query.limit ?? DEFAULT_LIMIT;
    const { filter, sort } = keyset('seq', -1, query.cursor);
    const rows = await this.entries
      .find({ shopId, shopCustomerId: customerId, ...filter })
      .sort(sort)
      .limit(limit + 1)
      .lean();
    return {
      customer: { id: customerId.toString(), name: customer.displayName, balance: customer.balance },
      ...toPage(rows, limit, 'seq', ledgerEntryView),
    };
  }

  /**
   * A manual correction, e.g. after a dispute (owner/manager only).
   * debit → a debit document (so FIFO treats it like any other debt);
   * credit → works like a payment without cash.
   */
  adjust(customerId: Types.ObjectId, dto: CreateAdjustmentDto, idempotencyKey: string | undefined) {
    const shopId = currentShopId();
    const userId = currentUserId();
    return this.idempotency.execute(idempotencyKey, { customerId: customerId.toString(), ...dto }, async (session) => {
      let balanceAfter: number;
      let entryId: Types.ObjectId;
      if (dto.direction === 'debit') {
        const { posted } = await this.invoices.createDebitDocument(session, {
          shopId,
          customerId,
          kind: 'adjustment',
          amount: dto.amount,
          memo: dto.reason,
          createdBy: userId,
        });
        balanceAfter = posted.balanceAfter;
        entryId = posted.entry._id;
      } else {
        const posted = await this.ledger.post(session, {
          shopId,
          customerId,
          type: 'ADJUSTMENT_CREDIT',
          amount: -dto.amount,
          refType: 'manual',
          refId: new Types.ObjectId(),
          createdBy: userId,
          memo: dto.reason,
        });
        await this.allocation.allocate(session, shopId, customerId, dto.amount);
        balanceAfter = posted.balanceAfter;
        entryId = posted.entry._id;
      }
      await this.outbox.add(session, shopId, 'ledger.adjusted', entryId, {
        customerId: customerId.toString(),
        direction: dto.direction,
        amount: dto.amount,
        reason: dto.reason,
        balanceAfter,
      });
      return { customer: { id: customerId.toString(), balance: balanceAfter }, entryId: entryId.toString() };
    });
  }

  reconcile(customerId: Types.ObjectId) {
    return this.reconciliation.checkCustomer(currentShopId(), customerId);
  }
}
