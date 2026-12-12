import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { DomainError, NotFoundError } from '../../common/errors';
import { currentShopId } from '../../common/tenant';
import { Shop } from '../shops/shop.schema';
import { Product } from './product.schema';

export const MAX_CATEGORIES = 200;

/** Categories are embedded in the shop document (small, bounded, always read with the shop). */
@Injectable()
export class CategoriesService {
  constructor(
    @InjectModel(Shop.name) private readonly shops: Model<Shop>,
    @InjectModel(Product.name) private readonly products: Model<Product>,
  ) {}

  async list() {
    const shop = await this.shops.findById(currentShopId()).select('categories').lean();
    return { data: (shop?.categories ?? []).map((c) => ({ id: c._id.toString(), name: c.name })) };
  }

  async create(name: string) {
    const shopId = currentShopId();
    const id = new Types.ObjectId();
    // Atomic: only adds if under the cap and the name isn't taken.
    const result = await this.shops.updateOne(
      {
        _id: shopId,
        [`categories.${MAX_CATEGORIES - 1}`]: { $exists: false },
        'categories.name': { $ne: name },
      },
      { $push: { categories: { _id: id, name } } },
    );
    if (result.modifiedCount === 0) {
      throw new DomainError(
        'CATEGORY_NOT_ADDED',
        `The category already exists or the limit of ${MAX_CATEGORIES} is reached`,
        HttpStatus.CONFLICT,
      );
    }
    return { id: id.toString(), name };
  }

  async rename(categoryId: Types.ObjectId, name: string) {
    const result = await this.shops.updateOne(
      { _id: currentShopId(), 'categories._id': categoryId },
      { $set: { 'categories.$.name': name } },
    );
    if (result.matchedCount === 0) throw new NotFoundError('Category');
    return { id: categoryId.toString(), name };
  }

  /** Removes the category; its products simply become uncategorised. */
  async remove(categoryId: Types.ObjectId) {
    const shopId = currentShopId();
    const result = await this.shops.updateOne({ _id: shopId }, { $pull: { categories: { _id: categoryId } } });
    if (result.modifiedCount === 0) throw new NotFoundError('Category');
    await this.products.updateMany({ shopId, categoryId }, { $unset: { categoryId: 1 } });
  }
}
