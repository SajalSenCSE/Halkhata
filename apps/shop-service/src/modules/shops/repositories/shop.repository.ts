import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import { keyset } from '@halkhata/server-core';
import { Shop, ShopSettings, ShopStatus } from '../schemas/shop.schema';

export type ShopRecord = Shop & { _id: Types.ObjectId; createdAt?: Date };
export type ShopCounter = 'invoiceSeq' | 'receiptSeq';

/** Data access for `shops` (the tenant root, so no tenant plugin: the _id IS the shop). */
@Injectable()
export class ShopRepository {
  constructor(@InjectModel(Shop.name) private readonly model: Model<Shop>) {}

  async create(session: ClientSession, data: Partial<Shop> & { _id: Types.ObjectId }): Promise<ShopRecord> {
    const [shop] = await this.model.create([data], { session });
    return shop.toObject();
  }

  findById(shopId: Types.ObjectId, session?: ClientSession): Promise<ShopRecord | null> {
    return this.model.findById(shopId).session(session ?? null).lean<ShopRecord>().exec();
  }

  findByIds(ids: Types.ObjectId[]): Promise<ShopRecord[]> {
    return this.model.find({ _id: { $in: ids } }).lean<ShopRecord[]>().exec();
  }

  update(shopId: Types.ObjectId, set: Record<string, unknown>): Promise<ShopRecord | null> {
    return this.model
      .findByIdAndUpdate(shopId, { $set: set }, { returnDocument: 'after', runValidators: true })
      .lean<ShopRecord>()
      .exec();
  }

  async getSettings(shopId: Types.ObjectId, session?: ClientSession): Promise<ShopSettings | undefined> {
    const shop = await this.model.findById(shopId).select('settings').session(session ?? null).lean();
    return shop?.settings;
  }

  /** Increments a per-shop counter inside the caller's transaction and returns the new value. */
  async nextCounter(session: ClientSession, shopId: Types.ObjectId, counter: ShopCounter): Promise<number> {
    const shop = await this.model
      .findOneAndUpdate(
        { _id: shopId },
        { $inc: { [counter]: 1 } },
        { session, returnDocument: 'after', projection: { [counter]: 1 } },
      )
      .lean();
    if (!shop) throw new Error('Shop not found while numbering');
    return shop[counter];
  }

  // ---- categories (embedded, bounded) ----

  async listCategories(shopId: Types.ObjectId) {
    const shop = await this.model.findById(shopId).select('categories').lean();
    return shop?.categories ?? [];
  }

  async hasCategory(shopId: Types.ObjectId, categoryId: Types.ObjectId): Promise<boolean> {
    return Boolean(await this.model.exists({ _id: shopId, 'categories._id': categoryId }));
  }

  /** Atomic: adds only if under the cap and the name is not taken. */
  async addCategory(shopId: Types.ObjectId, category: { _id: Types.ObjectId; name: string }, max: number) {
    const result = await this.model.updateOne(
      { _id: shopId, [`categories.${max - 1}`]: { $exists: false }, 'categories.name': { $ne: category.name } },
      { $push: { categories: category } },
    );
    return result.modifiedCount === 1;
  }

  async renameCategory(shopId: Types.ObjectId, categoryId: Types.ObjectId, name: string) {
    const result = await this.model.updateOne(
      { _id: shopId, 'categories._id': categoryId },
      { $set: { 'categories.$.name': name } },
    );
    return result.matchedCount === 1;
  }

  async removeCategory(shopId: Types.ObjectId, categoryId: Types.ObjectId) {
    const result = await this.model.updateOne({ _id: shopId }, { $pull: { categories: { _id: categoryId } } });
    return result.modifiedCount === 1;
  }

  // ---- platform admin ----

  async listAll(query: { status?: ShopStatus; q?: string; cursor?: string; limit: number }) {
    const { filter: cursorFilter, sort } = keyset('_id', -1, query.cursor);
    const filter: Record<string, unknown> = {};
    if (query.status) filter.status = query.status;
    if (query.q) filter.slug = { $regex: `^${query.q.toLowerCase().replace(/[^a-z0-9-]/g, '')}` };
    return this.model
      .find(query.cursor ? { ...filter, $and: [cursorFilter] } : filter)
      .sort(sort)
      .limit(query.limit + 1)
      .lean<ShopRecord[]>()
      .exec();
  }

  setVerification(shopId: Types.ObjectId, status: 'verified' | 'rejected', note?: string) {
    return this.model
      .findByIdAndUpdate(
        shopId,
        { $set: { verification: { status, reviewedAt: new Date(), note } } },
        { returnDocument: 'after' },
      )
      .lean<ShopRecord>()
      .exec();
  }

  setStatus(shopId: Types.ObjectId, status: ShopStatus) {
    return this.model.findByIdAndUpdate(shopId, { $set: { status } }, { returnDocument: 'after' }).lean<ShopRecord>().exec();
  }

  countByStatus() {
    return this.model.aggregate<{ _id: ShopStatus; count: number }>([{ $group: { _id: '$status', count: { $sum: 1 } } }]);
  }
}
