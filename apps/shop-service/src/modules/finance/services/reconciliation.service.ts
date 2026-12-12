import { Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
import { NotFoundError } from '@halkhata/server-core';
import { CustomerRepository } from '../../customers/repositories/customer.repository';
import { InvoiceRepository } from '../repositories/invoice.repository';
import { LedgerEntryRepository } from '../repositories/ledger-entry.repository';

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
    private readonly customers: CustomerRepository,
    private readonly entries: LedgerEntryRepository,
    private readonly invoices: InvoiceRepository,
  ) {}

  async checkCustomer(shopId: Types.ObjectId, customerId: Types.ObjectId): Promise<ReconciliationReport> {
    const customer = await this.customers.findById(shopId, customerId);
    if (!customer) throw new NotFoundError('Customer');

    const ledger = await this.entries.summary(shopId, customerId);
    const docs = await this.invoices.dueSummary(shopId, customerId);
    const advance = Math.max(0, -customer.balance);
    const issues: string[] = [];

    if (ledger.sum !== customer.balance) issues.push(`balance ${customer.balance} ≠ ledger sum ${ledger.sum}`);
    if (ledger.lastBalanceAfter !== customer.balance) {
      issues.push(`balance ≠ last entry balanceAfter ${ledger.lastBalanceAfter}`);
    }
    if (ledger.count !== customer.ledgerSeq || ledger.maxSeq !== ledger.count) {
      issues.push(`ledger sequence has gaps (entries ${ledger.count}, ledgerSeq ${customer.ledgerSeq})`);
    }
    if (docs.due - advance !== customer.balance) {
      issues.push(`open due ${docs.due} − advance ${advance} ≠ balance ${customer.balance}`);
    }
    if (docs.bad > 0) issues.push(`${docs.bad} document(s) where paid + due ≠ total`);

    return {
      ok: issues.length === 0,
      balance: customer.balance,
      ledgerSum: ledger.sum,
      lastBalanceAfter: ledger.lastBalanceAfter,
      entries: ledger.count,
      openDue: docs.due,
      advance,
      issues,
    };
  }
}
