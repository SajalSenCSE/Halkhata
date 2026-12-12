import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { DomainError, NotFoundError } from '../../common/errors';
import { DEFAULT_LIMIT, escapeRegex, keyset, toPage } from '../../common/pagination';
import { currentShopId } from '../../common/tenant';
import { Shop } from '../shops/shop.schema';
import { CreateProductDto, ListProductsQuery, UpdateProductDto } from './dto';
import { PRICE_HISTORY_CAP, Product } from './product.schema';

type ProductRow = Product & { _id: Types.ObjectId };

export function productView(p: ProductRow) {
  return {
    id: p._id.toString(),
    name: p.name,
    nameBn: p.nameBn ?? null,
    categoryId: p.categoryId?.toString() ?? null,
    unit: p.unit,
    price: p.price,
    sku: p.sku ?? null,
    barcode: p.barcode ?? null,
    archived: Boolean(p.archivedAt),
    priceHistory: p.priceHistory ?? [],
  };
}

@Injectable()
export class ProductsService {
  constructor(
    @InjectModel(Product.name) private readonly products: Model<Product>,
    @InjectModel(Shop.name) private readonly shops: Model<Shop>,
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
    return productView(product.toObject());
  }

  /** Typeahead for invoice entry: name prefix, A–Z. Archived products are hidden by default. */
  async list(query: ListProductsQuery) {
    const shopId = currentShopId();
    const limit = query.limit ?? DEFAULT_LIMIT;
    const { filter: cursorFilter, sort } = keyset('searchName', 1, query.cursor);
    const filter: Record<string, unknown> = { shopId };
    if (!query.includeArchived) filter.archivedAt = { $exists: false };
    if (query.categoryId) filter.categoryId = new Types.ObjectId(query.categoryId);
    if (query.q) {
      const prefix = escapeRegex(query.q.toLowerCase());
      filter.$or = [{ searchName: { $regex: `^${prefix}` } }, { nameBn: { $regex: `^${escapeRegex(query.q)}` } }];
    }
    const rows = await this.products
      .find(query.cursor ? { ...filter, $and: [cursorFilter] } : filter)
      .sort(sort)
      .limit(limit + 1)
      .lean();
    return toPage(rows, limit, 'searchName', productView);
  }

  async get(productId: Types.ObjectId) {
    const product = await this.products.findOne({ shopId: currentShopId(), _id: productId }).lean();
    if (!product) throw new NotFoundError('Product');
    return productView(product);
  }

  /** A price change is added to the capped price history. Old invoices are not affected. */
  async update(productId: Types.ObjectId, dto: UpdateProductDto) {
    const shopId = currentShopId();
    const product = await this.products.findOne({ shopId, _id: productId });
    if (!product) throw new NotFoundError('Product');
    if (dto.categoryId) await this.assertCategory(shopId, dto.categoryId);

    if (dto.name !== undefined) {
      product.name = dto.name;
      product.searchName = dto.name.toLowerCase();
    }
    if (dto.nameBn !== undefined) product.nameBn = dto.nameBn;
    if (dto.unit !== undefined) product.unit = dto.unit;
    if (dto.sku !== undefined) product.sku = dto.sku;
    if (dto.barcode !== undefined) product.barcode = dto.barcode;
    if (dto.categoryId !== undefined) {
      product.categoryId = dto.categoryId ? new Types.ObjectId(dto.categoryId) : undefined;
    }
    if (dto.price !== undefined && dto.price !== product.price) {
      product.price = dto.price;
      product.priceHistory = [...product.priceHistory, { price: dto.price, from: new Date() }].slice(
        -PRICE_HISTORY_CAP,
      );
    }
    await product.save();
    return productView(product.toObject());
  }

  /** Products are archived, never deleted: old invoices still reference them. */
  async setArchived(productId: Types.ObjectId, archived: boolean) {
    const product = await this.products
      .findOneAndUpdate(
        { shopId: currentShopId(), _id: productId },
        archived ? { $set: { archivedAt: new Date() } } : { $unset: { archivedAt: 1 } },
        { returnDocument: 'after' },
      )
      .lean();
    if (!product) throw new NotFoundError('Product');
    return productView(product);
  }

  private async assertCategory(shopId: Types.ObjectId, categoryId: string) {
    const exists = await this.shops.exists({ _id: shopId, 'categories._id': new Types.ObjectId(categoryId) });
    if (!exists) throw new DomainError('CATEGORY_NOT_FOUND', 'Category not found');
  }
}
