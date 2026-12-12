import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { Types } from 'mongoose';
import { COMMON_UNITS } from '@halkhata/shared';
import { ObjectIdPipe } from '../../common/object-id.pipe';
import { RequireShopPermission, ShopAccessGuard } from '../shops/shop-access.guard';
import { CategoriesService } from './categories.service';
import { CategoryDto, CreateProductDto, ListProductsQuery, UpdateProductDto } from './dto';
import { ProductsService } from './products.service';

@Controller('shops/:shopId/products')
@UseGuards(ShopAccessGuard)
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Post()
  @RequireShopPermission('products.write')
  create(@Body() dto: CreateProductDto) {
    return this.products.create(dto);
  }

  @Get()
  @RequireShopPermission('products.read')
  list(@Query() query: ListProductsQuery) {
    return this.products.list(query);
  }

  @Get(':productId')
  @RequireShopPermission('products.read')
  get(@Param('productId', ObjectIdPipe) id: Types.ObjectId) {
    return this.products.get(id);
  }

  @Patch(':productId')
  @RequireShopPermission('products.write')
  update(@Param('productId', ObjectIdPipe) id: Types.ObjectId, @Body() dto: UpdateProductDto) {
    return this.products.update(id, dto);
  }

  /** Archive (products are never deleted, so old invoices stay intact). */
  @Delete(':productId')
  @RequireShopPermission('products.write')
  archive(@Param('productId', ObjectIdPipe) id: Types.ObjectId) {
    return this.products.setArchived(id, true);
  }

  @Post(':productId/restore')
  @RequireShopPermission('products.write')
  restore(@Param('productId', ObjectIdPipe) id: Types.ObjectId) {
    return this.products.setArchived(id, false);
  }
}

@Controller('shops/:shopId/categories')
@UseGuards(ShopAccessGuard)
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Get()
  @RequireShopPermission('products.read')
  list() {
    return this.categories.list();
  }

  @Post()
  @RequireShopPermission('products.write')
  create(@Body() dto: CategoryDto) {
    return this.categories.create(dto.name);
  }

  @Patch(':categoryId')
  @RequireShopPermission('products.write')
  rename(@Param('categoryId', ObjectIdPipe) id: Types.ObjectId, @Body() dto: CategoryDto) {
    return this.categories.rename(id, dto.name);
  }

  @Delete(':categoryId')
  @HttpCode(204)
  @RequireShopPermission('products.write')
  async remove(@Param('categoryId', ObjectIdPipe) id: Types.ObjectId): Promise<void> {
    await this.categories.remove(id);
  }
}

/** Suggested units for product forms. */
@Controller('units')
export class UnitsController {
  @Get()
  list() {
    return { data: COMMON_UNITS };
  }
}
