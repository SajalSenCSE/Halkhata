import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import { keyset } from '@halkhata/server-core';
import { Invoice, InvoiceKind, PaymentStatus } from '../schemas/invoice.schema';

export type InvoiceRecord = Invoice & { _id: Types.ObjectId; createdAt?: Date };

export interface InvoiceListFilter {
  customerId?: Types.ObjectId;
  paymentStatus?: PaymentStatus;
  kind?: InvoiceKind;
  status?: 'posted' | 'void';
  from?: Date;
  to?: Date;
  cursor?: string;
  limit: number;
}

/** Data access for `invoices` (sales, opening balances, debit adjustments). */
@Injectable()
export class InvoiceRepository {
  constructor(@InjectModel(Invoice.name) private readonly model: Model<Invoice>) {}

  async create(session: ClientSession, data: Partial<Invoice> & { _id: Types.ObjectId }): Promise<InvoiceRecord> {
    const [doc] = await this.model.create([data], { session });
    return doc.toObject();
  }

  findById(shopId: Types.ObjectId, id: Types.ObjectId, session?: ClientSession): Promise<InvoiceRecord | null> {
    return this.model.findOne({ shopId, _id: id }).session(session ?? null).lean<InvoiceRecord>().exec();
  }

  async exists(shopId: Types.ObjectId, id: Types.ObjectId): Promise<boolean> {
    return Boolean(await this.model.exists({ shopId, _id: id }));
  }

  update(
    session: ClientSession,
    shopId: Types.ObjectId,
    id: Types.ObjectId,
    set: Record<string, unknown>,
    unset: string[] = [],
  ): Promise<InvoiceRecord | null> {
    return this.model
      .findOneAndUpdate(
        { shopId, _id: id },
        { $set: set, ...(unset.length ? { $unset: Object.fromEntries(unset.map((k) => [k, 1])) } : {}) },
        { session, returnDocument: 'after', runValidators: true },
      )
      .lean<InvoiceRecord>()
      .exec();
  }

  /** Lightweight paid/due update used by FIFO allocation. */
  async setPayment(
    session: ClientSession,
    shopId: Types.ObjectId,
    id: Types.ObjectId,
    set: { paidAmount: number; dueAmount: number; paymentStatus: PaymentStatus; fullyPaidAt?: Date },
    clearFullyPaid: boolean,
  ): Promise<void> {
    await this.model.updateOne(
      { shopId, _id: id },
      { $set: set, ...(clearFullyPaid ? { $unset: { fullyPaidAt: 1 } } : {}) },
      { session },
    );
  }

  /** Posted documents that still have something due, oldest first (FIFO). */
  findOpen(session: ClientSession, shopId: Types.ObjectId, customerId: Types.ObjectId, limit: number) {
    return this.model
      .find({ shopId, shopCustomerId: customerId, status: 'posted', dueAmount: { $gt: 0 } })
      .sort({ issuedAt: 1, _id: 1 })
      .limit(limit)
      .select('number total paidAmount dueAmount')
      .session(session)
      .lean()
      .exec();
  }

  /** Posted documents with payments on them, newest first (to release credit). */
  findPaid(session: ClientSession, shopId: Types.ObjectId, customerId: Types.ObjectId, limit: number) {
    return this.model
      .find({ shopId, shopCustomerId: customerId, status: 'posted', paidAmount: { $gt: 0 } })
      .sort({ issuedAt: -1, _id: -1 })
      .limit(limit)
      .select('total paidAmount dueAmount')
      .session(session)
      .lean()
      .exec();
  }

  list(shopId: Types.ObjectId, f: InvoiceListFilter): Promise<InvoiceRecord[]> {
    const { filter: cursorFilter, sort } = keyset('issuedAt', -1, f.cursor);
    const filter: Record<string, unknown> = { shopId };
    if (f.customerId) filter.shopCustomerId = f.customerId;
    if (f.paymentStatus) filter.paymentStatus = f.paymentStatus;
    if (f.kind) filter.kind = f.kind;
    if (f.status) filter.status = f.status;
    if (f.from || f.to) {
      filter.issuedAt = { ...(f.from ? { $gte: f.from } : {}), ...(f.to ? { $lt: f.to } : {}) };
    }
    // The cursor condition is ANDed separately so it can't overwrite the date range.
    return this.model
      .find(f.cursor ? { ...filter, $and: [cursorFilter] } : filter)
      .sort(sort)
      .limit(f.limit + 1)
      .lean<InvoiceRecord[]>()
      .exec();
  }

  /** Σ due of posted documents, and how many break paid + due = total (reconciliation). */
  async dueSummary(shopId: Types.ObjectId, customerId: Types.ObjectId) {
    const [docs] = await this.model.aggregate<{ due: number; bad: number }>([
      { $match: { shopId, shopCustomerId: customerId, status: 'posted' } },
      {
        $group: {
          _id: null,
          due: { $sum: '$dueAmount' },
          bad: { $sum: { $cond: [{ $ne: [{ $add: ['$paidAmount', '$dueAmount'] }, '$total'] }, 1, 0] } },
        },
      },
    ]);
    return { due: docs?.due ?? 0, bad: docs?.bad ?? 0 };
  }

  async salesBetween(shopId: Types.ObjectId, start: Date, end: Date) {
    const [sales] = await this.model.aggregate<{ amount: number; count: number }>([
      { $match: { shopId, issuedAt: { $gte: start, $lt: end }, kind: 'sale', status: 'posted' } },
      { $group: { _id: null, amount: { $sum: '$total' }, count: { $sum: 1 } } },
    ]);
    return { amount: sales?.amount ?? 0, count: sales?.count ?? 0 };
  }
}
