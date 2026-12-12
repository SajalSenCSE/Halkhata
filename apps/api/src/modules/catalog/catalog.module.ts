import { Module } from '@nestjs/common';
import { CategoriesController, ProductsController, UnitsController } from './catalog.controllers';
import { CategoriesService } from './categories.service';
import { ProductsService } from './products.service';

@Module({
  controllers: [ProductsController, CategoriesController, UnitsController],
  providers: [ProductsService, CategoriesService],
})
export class CatalogModule {}
