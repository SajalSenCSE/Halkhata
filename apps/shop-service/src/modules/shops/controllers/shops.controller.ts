import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Types } from 'mongoose';
import { CurrentUserId, ObjectIdPipe } from '@halkhata/server-core';
import { CreateShopDto, UpdateShopDto } from '../dto';
import { RequireShopPermission, ShopAccessGuard } from '../guards/shop-access.guard';
import { ShopsService } from '../services/shops.service';
import { toShopDetail } from '../views';

@ApiTags('Shops')
@Controller('v1/shops')
export class ShopsController {
  constructor(private readonly shops: ShopsService) {}

  @Post()
  async create(@CurrentUserId() userId: string, @Body() dto: CreateShopDto) {
    return toShopDetail(await this.shops.create(new Types.ObjectId(userId), dto));
  }

  @Get()
  async list(@CurrentUserId() userId: string) {
    return { data: await this.shops.listForUser(new Types.ObjectId(userId)) };
  }

  @Get(':shopId')
  @UseGuards(ShopAccessGuard)
  async get(@Param('shopId', ObjectIdPipe) shopId: Types.ObjectId) {
    return toShopDetail(await this.shops.get(shopId));
  }

  @Patch(':shopId')
  @UseGuards(ShopAccessGuard)
  @RequireShopPermission('shop.settings.manage')
  async update(@Param('shopId', ObjectIdPipe) shopId: Types.ObjectId, @Body() dto: UpdateShopDto) {
    return toShopDetail(await this.shops.update(shopId, dto));
  }
}
