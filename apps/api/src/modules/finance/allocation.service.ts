import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import { Invoice, paymentStatusOf } from './invoice.schema';

export interface Allocation {
  invoiceId: Types.ObjectId;
  number: string;
  amount: number;
}

const BATCH = 50;

/**
 * FIFO matching of credit (payments, credit adjustments) to debit documents (D2).
 *
 * Invariant kept by every operation, per customer:
 *   Σ dueAmount of posted documents − advance = balance,  where advance = max(0, −balance)
 * so a customer has either unpaid documents or advance credit, never both.
 * All methods must run in the same transaction as the matching LedgerService.post call,
 * after it (that call holds the customer's write lock).
 */
@Injectable()
export class AllocationService {
  constructor(@InjectModel(Invoice.name) private readonly invoices: Model<Invoice>) {}

  /**
   * Applies `amount` of credit to the oldest unpaid documents first.
   * Whatever is left over stays as advance credit (it is already in the balance).
   */
  async allocate(
    session: ClientSession,
    shopId: Types.ObjectId,
    customerId: Types.ObjectId,
    amount: number,
  ): Promise<{ allocations: Allocation[]; leftover: number }> {
    const allocations: Allocation[] = [];
    let remaining = amount;
    const now = new Date();

    while (remaining > 0) {
      const open = await this.invoices
        .find({ shopId, shopCustomerId: customerId, status: 'posted', dueAmount: { $gt: 0 } })
        .sort({ issuedAt: 1, _id: 1 })
        .limit(BATCH)
        .select('number total paidAmount dueAmount')
        .session(session)
        .lean();
      if (open.length === 0) break;

      for (const doc of open) {
        const take = Math.min(doc.dueAmount, remaining);
        const paid = doc.paidAmount + take;
        const due = doc.dueAmount - take;
        await this.invoices.updateOne(
          { shopId, _id: doc._id },
          {
            $set: {
              paidAmount: paid,
              dueAmount: due,
              paymentStatus: paymentStatusOf(doc.total, paid),
              ...(due === 0 ? { fullyPaidAt: now } : {}),
            },
          },
          { session },
        );
        allocations.push({ invoiceId: doc._id, number: doc.number, amount: take });
        remaining -= take;
        if (remaining === 0) break;
      }
    }
    return { allocations, leftover: remaining };
  }

  /**
   * The reverse of allocate, used when credit is taken back (a payment voided).
   * Uses up advance credit first, then re-opens the most recently paid documents (LIFO).
   */
  async release(
    session: ClientSession,
    shopId: Types.ObjectId,
    customerId: Types.ObjectId,
    amount: number,
    advanceBefore: number,
  ): Promise<void> {
    let remaining = amount - Math.min(amount, advanceBefore);

    while (remaining > 0) {
      const paidDocs = await this.invoices
        .find({ shopId, shopCustomerId: customerId, status: 'posted', paidAmount: { $gt: 0 } })
        .sort({ issuedAt: -1, _id: -1 })
        .limit(BATCH)
        .select('total paidAmount dueAmount')
        .session(session)
        .lean();
      if (paidDocs.length === 0) {
        // The invariant guarantees enough paid documents; reaching here means data drift.
        throw new Error('Ledger allocation inconsistency: not enough paid documents to release');
      }
      for (const doc of paidDocs) {
        const give = Math.min(doc.paidAmount, remaining);
        const paid = doc.paidAmount - give;
        await this.invoices.updateOne(
          { shopId, _id: doc._id },
          {
            $set: {
              paidAmount: paid,
              dueAmount: doc.dueAmount + give,
              paymentStatus: paymentStatusOf(doc.total, paid),
            },
            $unset: { fullyPaidAt: 1 },
          },
          { session },
        );
        remaining -= give;
        if (remaining === 0) break;
      }
    }
  }

  /** Applies existing advance credit to a newly created or increased document. */
  applyAdvance(advanceBefore: number, due: number): number {
    return Math.min(Math.max(0, advanceBefore), due);
  }
}
