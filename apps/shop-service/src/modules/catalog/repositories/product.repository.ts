import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import { escapeRegex, keyset } from '@halkhata/server-core';
import { Product } from '../schemas/product.schema';

export type ProductRecord = Product & { _id: Types.ObjectId };

/** Data access for `products`. Every query is filtered by shopId (tenant plugin). */
@Injectable()
export class ProductRepository {
  constructor(@InjectModel(Product.name) private readonly model: Model<Product>) {}

  async create(data: Partial<Product>): Promise<ProductRecord> {
    return (await this.model.create(data)).toObject();
  }

  findById(shopId: Types.ObjectId, id: Types.ObjectId): Promise<ProductRecord | null> {
    return this.model.findOne({ shopId, _id: id }).lean<ProductRecord>().exec();
  }

  findByIds(shopId: Types.ObjectId, ids: Types.ObjectId[], session?: ClientSession): Promise<ProductRecord[]> {
    return this.model.find({ shopId, _id: { $in: ids } }).session(session ?? null).lean<ProductRecord[]>().exec();
  }

  /** Name/Bangla-name prefix search, A–Z, keyset paginated. */
  list(
    shopId: Types.ObjectId,
    f: { q?: string; categoryId?: string; includeArchived?: boolean; cursor?: string; limit: number },
  ): Promise<ProductRecord[]> {
    const { filter: cursorFilter, sort } = keyset('searchName', 1, f.cursor);
    const filter: Record<string, unknown> = { shopId };
    if (!f.includeArchived) filter.archivedAt = { $exists: false };
    if (f.categoryId) filter.categoryId = new Types.ObjectId(f.categoryId);
    if (f.q) {
      filter.$or = [
        { searchName: { $regex: `^${escapeRegex(f.q.toLowerCase())}` } },
        { nameBn: { $regex: `^${escapeRegex(f.q)}` } },
      ];
    }
    return this.model
      .find(f.cursor ? { ...filter, $and: [cursorFilter] } : filter)
      .sort(sort)
      .limit(f.limit + 1)
      .lean<ProductRecord[]>()
      .exec();
  }

  update(shopId: Types.ObjectId, id: Types.ObjectId, update: Record<string, unknown>): Promise<ProductRecord | null> {
    return this.model
      .findOneAndUpdate({ shopId, _id: id }, update, { returnDocument: 'after', runValidators: true })
      .lean<ProductRecord>()
      .exec();
  }

  async clearCategory(shopId: Types.ObjectId, categoryId: Types.ObjectId): Promise<void> {
    await this.model.updateMany({ shopId, categoryId }, { $unset: { categoryId: 1 } });
  }
}
