import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Types } from 'mongoose';
import { InternalServiceGuard, ObjectIdPipe, Public } from '@halkhata/server-core';
import { AdminShopsQuery, ShopStatusDto, ShopVerificationDto } from '../dto';
import { AdminShopsService } from '../services/admin-shops.service';

/** For admin-service: list, verify and change the status of shops. */
@ApiExcludeController()
@Controller('internal/shops')
@Public()
@UseGuards(InternalServiceGuard)
export class InternalShopsController {
  constructor(private readonly shops: AdminShopsService) {}

  @Get()
  list(@Query() query: AdminShopsQuery) {
    return this.shops.list(query);
  }

  @Get('stats')
  stats() {
    return this.shops.stats();
  }

  @Get(':shopId')
  get(@Param('shopId', ObjectIdPipe) shopId: Types.ObjectId) {
    return this.shops.get(shopId);
  }

  @Post(':shopId/verification')
  review(@Param('shopId', ObjectIdPipe) shopId: Types.ObjectId, @Body() dto: ShopVerificationDto) {
    return this.shops.review(shopId, dto.decision, dto.note);
  }

  @Post(':shopId/status')
  setStatus(@Param('shopId', ObjectIdPipe) shopId: Types.ObjectId, @Body() dto: ShopStatusDto) {
    return this.shops.setStatus(shopId, dto.status);
  }
}
