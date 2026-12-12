import { Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
import { currentShopId, DEFAULT_LIMIT, DomainError, NotFoundError, toPage } from '@halkhata/server-core';
import { ShopRepository } from '../../shops/repositories/shop.repository';
import { CreateProductDto, ListProductsQuery, UpdateProductDto } from '../dto';
import { ProductRepository } from '../repositories/product.repository';
import { PRICE_HISTORY_CAP } from '../schemas/product.schema';
import { productView } from '../views';

@Injectable()
export class ProductsService {
  constructor(
    private readonly products: ProductRepository,
    private readonly shops: ShopRepository,
  ) {}

  async create(dto: CreateProductDto) {
    const shopId = currentShopId();
    if (dto.categoryId) await this.assertCategory(shopId, dto.categoryId);
    const product = await this.products.create({
      shopId,
      ...dto,
      searchName: dto.name.toLowerCase(),
      categoryId: dto.categoryId ? new Types.ObjectId(dto.categoryId) : undefined,
      priceHistory: [{ price: dto.price, from: new Date() }],
    });
    return productView(product);
  }

  /** Typeahead for invoice entry: name prefix, A–Z. Archived products are hidden by default. */
  async list(query: ListProductsQuery) {
    const limit = query.limit ?? DEFAULT_LIMIT;
    const rows = await this.products.list(currentShopId(), { ...query, limit });
    return toPage(rows, limit, 'searchName', productView);
  }

  async get(productId: Types.ObjectId) {
    const product = await this.products.findById(currentShopId(), productId);
    if (!product) throw new NotFoundError('Product');
    return productView(product);
  }

  /** A price change is added to the capped price history. Old invoices are not affected. */
  async update(productId: Types.ObjectId, dto: UpdateProductDto) {
    const shopId = currentShopId();
    const product = await this.products.findById(shopId, productId);
    if (!product) throw new NotFoundError('Product');
    if (dto.categoryId) await this.assertCategory(shopId, dto.categoryId);

    const set: Record<string, unknown> = {};
    const unset: Record<string, 1> = {};
    if (dto.name !== undefined) {
      set.name = dto.name;
      set.searchName = dto.name.toLowerCase();
    }
    if (dto.nameBn !== undefined) set.nameBn = dto.nameBn;
    if (dto.unit !== undefined) set.unit = dto.unit;
    if (dto.sku !== undefined) set.sku = dto.sku;
    if (dto.barcode !== undefined) set.barcode = dto.barcode;
    if (dto.categoryId !== undefined) {
      if (dto.categoryId) set.categoryId = new Types.ObjectId(dto.categoryId);
      else unset.categoryId = 1;
    }
    if (dto.price !== undefined && dto.price !== product.price) {
      set.price = dto.price;
      set.priceHistory = [...product.priceHistory, { price: dto.price, from: new Date() }].slice(-PRICE_HISTORY_CAP);
    }
    const updated = await this.products.update(shopId, productId, {
      ...(Object.keys(set).length ? { $set: set } : {}),
      ...(Object.keys(unset).length ? { $unset: unset } : {}),
    });
    if (!updated) throw new NotFoundError('Product');
    return productView(updated);
  }

  /** Products are archived, never deleted: old invoices still reference them. */
  async setArchived(productId: Types.ObjectId, archived: boolean) {
    const product = await this.products.update(
      currentShopId(),
      productId,
      archived ? { $set: { archivedAt: new Date() } } : { $unset: { archivedAt: 1 } },
    );
    if (!product) throw new NotFoundError('Product');
    return productView(product);
  }

  private async assertCategory(shopId: Types.ObjectId, categoryId: string) {
    if (!(await this.shops.hasCategory(shopId, new Types.ObjectId(categoryId)))) {
      throw new DomainError('CATEGORY_NOT_FOUND', 'Category not found');
    }
  }
}
