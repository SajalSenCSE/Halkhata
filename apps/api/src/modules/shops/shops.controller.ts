import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { CurrentUserId } from '../../common/current-user';
import { CreateShopDto, UpdateShopDto } from './dto';
import { RequireShopPermission, ShopAccessGuard } from './shop-access.guard';
import { ShopsService, toShopDetail } from './shops.service';

@Controller('shops')
export class ShopsController {
  constructor(private readonly shops: ShopsService) {}

  @Post()
  async create(@CurrentUserId() userId: string, @Body() dto: CreateShopDto) {
    return toShopDetail(await this.shops.create(userId, dto));
  }

  @Get()
  list(@CurrentUserId() userId: string) {
    return this.shops.listForUser(userId).then((data) => ({ data }));
  }

  @Get(':shopId')
  @UseGuards(ShopAccessGuard)
  async get(@Param('shopId') shopId: string) {
    return toShopDetail(await this.shops.get(shopId));
  }

  @Patch(':shopId')
  @UseGuards(ShopAccessGuard)
  @RequireShopPermission('shop.settings.manage')
  async update(@Param('shopId') shopId: string, @Body() dto: UpdateShopDto) {
    return toShopDetail(await this.shops.update(shopId, dto));
  }
}
