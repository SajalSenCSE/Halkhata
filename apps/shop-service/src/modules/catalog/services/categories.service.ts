import { HttpStatus, Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
import { currentShopId, DomainError, NotFoundError } from '@halkhata/server-core';
import { ShopRepository } from '../../shops/repositories/shop.repository';
import { ProductRepository } from '../repositories/product.repository';

export const MAX_CATEGORIES = 200;

/** Categories are embedded in the shop document (small, bounded, always read with the shop). */
@Injectable()
export class CategoriesService {
  constructor(
    private readonly shops: ShopRepository,
    private readonly products: ProductRepository,
  ) {}

  async list() {
    const categories = await this.shops.listCategories(currentShopId());
    return { data: categories.map((c) => ({ id: c._id.toString(), name: c.name })) };
  }

  async create(name: string) {
    const id = new Types.ObjectId();
    if (!(await this.shops.addCategory(currentShopId(), { _id: id, name }, MAX_CATEGORIES))) {
      throw new DomainError(
        'CATEGORY_NOT_ADDED',
        `The category already exists or the limit of ${MAX_CATEGORIES} is reached`,
        HttpStatus.CONFLICT,
      );
    }
    return { id: id.toString(), name };
  }

  async rename(categoryId: Types.ObjectId, name: string) {
    if (!(await this.shops.renameCategory(currentShopId(), categoryId, name))) throw new NotFoundError('Category');
    return { id: categoryId.toString(), name };
  }

  /** Removes the category; its products simply become uncategorised. */
  async remove(categoryId: Types.ObjectId) {
    const shopId = currentShopId();
    if (!(await this.shops.removeCategory(shopId, categoryId))) throw new NotFoundError('Category');
    await this.products.clearCategory(shopId, categoryId);
  }
}
