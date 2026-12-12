import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import { keyset } from '@halkhata/server-core';
import { LedgerEntry } from '../schemas/ledger-entry.schema';

export type LedgerEntryRecord = LedgerEntry & { _id: Types.ObjectId; createdAt?: Date };

/** Data access for `ledger_entries`. Append-only: there is deliberately no update or delete. */
@Injectable()
export class LedgerEntryRepository {
  constructor(@InjectModel(LedgerEntry.name) private readonly model: Model<LedgerEntry>) {}

  async append(session: ClientSession, data: Omit<LedgerEntry, 'createdAt'>): Promise<LedgerEntryRecord> {
    const [entry] = await this.model.create([data], { session });
    return entry.toObject();
  }

  /** The customer's statement, newest first. */
  page(shopId: Types.ObjectId, customerId: Types.ObjectId, cursor: string | undefined, limit: number) {
    const { filter, sort } = keyset('seq', -1, cursor);
    return this.model
      .find({ shopId, shopCustomerId: customerId, ...filter })
      .sort(sort)
      .limit(limit + 1)
      .lean<LedgerEntryRecord[]>()
      .exec();
  }

  async summary(shopId: Types.ObjectId, customerId: Types.ObjectId) {
    const [ledger] = await this.model.aggregate<{ sum: number; count: number; maxSeq: number }>([
      { $match: { shopId, shopCustomerId: customerId } },
      { $group: { _id: null, sum: { $sum: '$amount' }, count: { $sum: 1 }, maxSeq: { $max: '$seq' } } },
    ]);
    const last = await this.model
      .findOne({ shopId, shopCustomerId: customerId })
      .sort({ seq: -1 })
      .select('balanceAfter')
      .lean();
    return {
      sum: ledger?.sum ?? 0,
      count: ledger?.count ?? 0,
      maxSeq: ledger?.maxSeq ?? 0,
      lastBalanceAfter: last?.balanceAfter ?? 0,
    };
  }
}
