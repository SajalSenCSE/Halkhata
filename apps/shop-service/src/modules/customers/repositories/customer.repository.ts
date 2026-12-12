import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import { escapeRegex, keyset } from '@halkhata/server-core';
import { ShopCustomer } from '../schemas/shop-customer.schema';

export type CustomerRecord = ShopCustomer & { _id: Types.ObjectId; createdAt?: Date };

export interface CustomerListFilter {
  status?: 'active' | 'inactive';
  hasDue?: boolean;
  q?: string;
  sort: 'name' | 'balance' | 'recent';
  cursor?: string;
  limit: number;
}

/** Data access for `shop_customers`. Every query is filtered by shopId (tenant plugin). */
@Injectable()
export class CustomerRepository {
  constructor(@InjectModel(ShopCustomer.name) private readonly model: Model<ShopCustomer>) {}

  async create(session: ClientSession, data: Partial<ShopCustomer>): Promise<CustomerRecord> {
    const [customer] = await this.model.create([data], { session });
    return customer.toObject();
  }

  findById(shopId: Types.ObjectId, id: Types.ObjectId, session?: ClientSession): Promise<CustomerRecord | null> {
    return this.model.findOne({ shopId, _id: id }).session(session ?? null).lean<CustomerRecord>().exec();
  }

  async exists(shopId: Types.ObjectId, id: Types.ObjectId, session?: ClientSession): Promise<boolean> {
    return Boolean(await this.model.exists({ shopId, _id: id }).session(session ?? null));
  }

  findByPhone(shopId: Types.ObjectId, phone: string): Promise<CustomerRecord | null> {
    return this.model.findOne({ shopId, phone }).lean<CustomerRecord>().exec();
  }

  /** The first customer of this shop already using one of these contacts. */
  findByContact(shopId: Types.ObjectId, phone?: string, email?: string) {
    const or = [...(phone ? [{ phone }] : []), ...(email ? [{ email }] : [])];
    if (or.length === 0) return Promise.resolve(null);
    return this.model.findOne({ shopId, $or: or }).select('_id displayName').lean().exec();
  }

  async list(shopId: Types.ObjectId, f: CustomerListFilter) {
    const [field, direction] =
      f.sort === 'balance' ? (['balance', -1] as const) : f.sort === 'recent' ? (['_id', -1] as const) : (['searchName', 1] as const);
    const { filter: cursorFilter, sort } = keyset(field, direction, f.cursor);
    const filter: Record<string, unknown> = { shopId };
    if (f.status) filter.status = f.status;
    if (f.hasDue === true) filter.balance = { $gt: 0 };
    if (f.hasDue === false) filter.balance = { $lte: 0 };
    if (f.q) Object.assign(filter, searchFilter(f.q));
    const rows = await this.model
      .find(f.cursor ? { ...filter, $and: [cursorFilter] } : filter)
      .sort(sort)
      .limit(f.limit + 1)
      .lean<CustomerRecord[]>();
    return { rows, field };
  }

  update(shopId: Types.ObjectId, id: Types.ObjectId, set: Record<string, unknown>, unset: string[] = []) {
    return this.model
      .findOneAndUpdate(
        { shopId, _id: id },
        { $set: set, ...(unset.length ? { $unset: Object.fromEntries(unset.map((k) => [k, 1])) } : {}) },
        { returnDocument: 'after', runValidators: true },
      )
      .lean<CustomerRecord>()
      .exec();
  }

  // ---- balance projection (LedgerService only) ----

  /**
   * Adds to the balance and takes the next ledger sequence number. This write locks
   * the customer document for the rest of the transaction (see LedgerService).
   */
  incrementBalance(
    session: ClientSession,
    shopId: Types.ObjectId,
    id: Types.ObjectId,
    amount: number,
    touch: Record<string, Date>,
  ): Promise<CustomerRecord | null> {
    return this.model
      .findOneAndUpdate(
        { shopId, _id: id },
        { $inc: { balance: amount, ledgerSeq: 1 }, $set: touch },
        { session, returnDocument: 'after' },
      )
      .lean<CustomerRecord>()
      .exec();
  }

  // ---- reports ----

  async outstanding(shopId: Types.ObjectId) {
    const [dues] = await this.model.aggregate<{ amount: number; customers: number }>([
      { $match: { shopId, balance: { $gt: 0 } } },
      { $group: { _id: null, amount: { $sum: '$balance' }, customers: { $sum: 1 } } },
    ]);
    return { amount: dues?.amount ?? 0, customers: dues?.customers ?? 0 };
  }

  topDebtors(shopId: Types.ObjectId, limit: number): Promise<CustomerRecord[]> {
    return this.model
      .find({ shopId, balance: { $gt: 0 } })
      .sort({ balance: -1, _id: -1 })
      .limit(limit)
      .lean<CustomerRecord[]>()
      .exec();
  }

  // ---- cross-shop, by user (customer app + account linking) ----

  /**
   * Links every not-yet-linked customer record that has this verified phone/email to the user.
   * Cross-tenant on purpose: one person can be a customer of many shops.
   */
  async linkUserByContact(userId: Types.ObjectId, phone: string | null, email: string | null): Promise<number> {
    const or = [...(phone ? [{ phone }] : []), ...(email ? [{ email }] : [])];
    if (or.length === 0) return 0;
    const result = await this.model
      .updateMany({ userId: { $exists: false }, $or: or }, { $set: { userId } })
      .setOptions({ crossTenant: true });
    return result.modifiedCount;
  }

  listForUser(userId: Types.ObjectId): Promise<CustomerRecord[]> {
    return this.model.find({ userId }).sort({ _id: 1 }).limit(500).setOptions({ crossTenant: true }).lean<CustomerRecord[]>().exec();
  }

  findForUser(userId: Types.ObjectId, id: Types.ObjectId): Promise<CustomerRecord | null> {
    return this.model.findOne({ _id: id, userId }).setOptions({ crossTenant: true }).lean<CustomerRecord>().exec();
  }
}

/** "01712…" searches phone numbers; anything else is a case-insensitive name prefix. */
function searchFilter(q: string): Record<string, unknown> {
  const digits = q.replace(/[\s-]/g, '');
  if (/^\+?\d{3,}$/.test(digits)) {
    const national = digits.replace(/^\+?880/, '').replace(/^0/, '');
    return { phone: { $regex: `^\\+880${escapeRegex(national)}` } };
  }
  return { searchName: { $regex: `^${escapeRegex(q.toLowerCase())}` } };
}
