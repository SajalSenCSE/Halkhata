import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { NotFoundError } from '../../common/errors';
import { ShopCustomer } from '../customers/shop-customer.schema';
import { Invoice } from './invoice.schema';
import { LedgerEntry } from './ledger-entry.schema';

export interface ReconciliationReport {
  ok: boolean;
  balance: number;
  ledgerSum: number;
  lastBalanceAfter: number;
  entries: number;
  openDue: number;
  advance: number;
  issues: string[];
}

/**
 * Verifies one customer's books (docs/ARCHITECTURE.md §11). Never auto-fixes:
 * a mismatch is a bug to investigate, then correct with an adjustment entry.
 * Used by the nightly job (Phase 6), the owner's "check" button, and the tests.
 */
@Injectable()
export class ReconciliationService {
  constructor(
    @InjectModel(ShopCustomer.name) private readonly customers: Model<ShopCustomer>,
    @InjectModel(LedgerEntry.name) private readonly entries: Model<LedgerEntry>,
    @InjectModel(Invoice.name) private readonly invoices: Model<Invoice>,
  ) {}

  async checkCustomer(shopId: Types.ObjectId, customerId: Types.ObjectId): Promise<ReconciliationReport> {
    const customer = await this.customers.findOne({ shopId, _id: customerId }).lean();
    if (!customer) throw new NotFoundError('Customer');

    const [ledger] = await this.entries.aggregate<{ sum: number; count: number; maxSeq: number }>([
      { $match: { shopId, shopCustomerId: customerId } },
      { $group: { _id: null, sum: { $sum: '$amount' }, count: { $sum: 1 }, maxSeq: { $max: '$seq' } } },
    ]);
    const last = await this.entries
      .findOne({ shopId, shopCustomerId: customerId })
      .sort({ seq: -1 })
      .select('balanceAfter')
      .lean();
    const [docs] = await this.invoices.aggregate<{ due: number; bad: number }>([
      { $match: { shopId, shopCustomerId: customerId, status: 'posted' } },
      {
        $group: {
          _id: null,
          due: { $sum: '$dueAmount' },
          bad: { $sum: { $cond: [{ $ne: [{ $add: ['$paidAmount', '$dueAmount'] }, '$total'] }, 1, 0] } },
        },
      },
    ]);

    const ledgerSum = ledger?.sum ?? 0;
    const count = ledger?.count ?? 0;
    const lastBalanceAfter = last?.balanceAfter ?? 0;
    const openDue = docs?.due ?? 0;
    const advance = Math.max(0, -customer.balance);
    const issues: string[] = [];

    if (ledgerSum !== customer.balance) issues.push(`balance ${customer.balance} ≠ ledger sum ${ledgerSum}`);
    if (lastBalanceAfter !== customer.balance) issues.push(`balance ≠ last entry balanceAfter ${lastBalanceAfter}`);
    if (count !== customer.ledgerSeq || (ledger?.maxSeq ?? 0) !== count) {
      issues.push(`ledger sequence has gaps (entries ${count}, ledgerSeq ${customer.ledgerSeq})`);
    }
    if (openDue - advance !== customer.balance) {
      issues.push(`open due ${openDue} − advance ${advance} ≠ balance ${customer.balance}`);
    }
    if ((docs?.bad ?? 0) > 0) issues.push(`${docs?.bad} document(s) where paid + due ≠ total`);

    return {
      ok: issues.length === 0,
      balance: customer.balance,
      ledgerSum,
      lastBalanceAfter,
      entries: count,
      openDue,
      advance,
      issues,
    };
  }
}
