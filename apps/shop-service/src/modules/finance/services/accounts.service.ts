import { Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
import { SHOP_EVENTS } from '@halkhata/shared';
import { currentShopId, currentUserId, DEFAULT_LIMIT, NotFoundError, toPage } from '@halkhata/server-core';
import { CustomerRepository } from '../../customers/repositories/customer.repository';
import { OutboxRepository } from '../../events/shop-outbox';
import { IdempotencyService } from '../../platform/services/idempotency.service';
import { CreateAdjustmentDto, LedgerQuery } from '../dto';
import { LedgerEntryRepository } from '../repositories/ledger-entry.repository';
import { ledgerEntryView } from '../views';
import { AllocationService } from './allocation.service';
import { InvoicesService } from './invoices.service';
import { LedgerService } from './ledger.service';
import { ReconciliationService } from './reconciliation.service';

/** Per-customer account operations: statement, manual adjustments, reconciliation. */
@Injectable()
export class AccountsService {
  constructor(
    private readonly entries: LedgerEntryRepository,
    private readonly customers: CustomerRepository,
    private readonly ledger: LedgerService,
    private readonly allocation: AllocationService,
    private readonly invoices: InvoicesService,
    private readonly reconciliation: ReconciliationService,
    private readonly idempotency: IdempotencyService,
    private readonly outbox: OutboxRepository,
  ) {}

  /** The customer's statement, newest entry first. */
  async statement(customerId: Types.ObjectId, query: LedgerQuery, shopId = currentShopId()) {
    const customer = await this.customers.findById(shopId, customerId);
    if (!customer) throw new NotFoundError('Customer');
    const limit = query.limit ?? DEFAULT_LIMIT;
    const rows = await this.entries.page(shopId, customerId, query.cursor, limit);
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
      await this.outbox.add(session, {
        type: SHOP_EVENTS.ledgerAdjusted,
        shopId,
        aggregateId: entryId,
        payload: {
          customerId: customerId.toString(),
          direction: dto.direction,
          amount: dto.amount,
          reason: dto.reason,
          balanceAfter,
        },
      });
      return { customer: { id: customerId.toString(), balance: balanceAfter }, entryId: entryId.toString() };
    });
  }

  reconcile(customerId: Types.ObjectId) {
    return this.reconciliation.checkCustomer(currentShopId(), customerId);
  }
}
