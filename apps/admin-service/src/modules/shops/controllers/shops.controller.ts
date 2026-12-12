import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Types } from 'mongoose';
import { Actors, CurrentUserId, ObjectIdPipe } from '@halkhata/server-core';
import { AuditQuery, NoteDto, RejectDto, ShopsQuery } from '../../dto';
import { AuditService } from '../../audit/services/audit.service';
import { ShopAdminService } from '../services/shop-admin.service';

@ApiTags('Admin: shops, dashboard, audit')
@Controller('v1/admin')
@Actors('admin')
export class AdminController {
  constructor(
    private readonly shops: ShopAdminService,
    private readonly audit: AuditService,
  ) {}

  @Get('dashboard')
  dashboard() {
    return this.shops.dashboard();
  }

  @Get('audit-logs')
  auditLogs(@Query() query: AuditQuery) {
    return this.audit.list(query);
  }

  @Get('shops')
  list(@Query() query: ShopsQuery) {
    return this.shops.list(query);
  }

  @Get('shops/:shopId')
  get(@Param('shopId', ObjectIdPipe) shopId: Types.ObjectId) {
    return this.shops.get(shopId.toString());
  }

  @Post('shops/:shopId/verification/verify')
  @HttpCode(200)
  verify(@CurrentUserId() adminId: string, @Param('shopId', ObjectIdPipe) shopId: Types.ObjectId, @Body() dto: NoteDto) {
    return this.shops.review(adminId, shopId.toString(), 'verified', dto.note);
  }

  @Post('shops/:shopId/verification/reject')
  @HttpCode(200)
  reject(@CurrentUserId() adminId: string, @Param('shopId', ObjectIdPipe) shopId: Types.ObjectId, @Body() dto: RejectDto) {
    return this.shops.review(adminId, shopId.toString(), 'rejected', dto.reason);
  }

  @Post('shops/:shopId/activate')
  @HttpCode(200)
  activate(@CurrentUserId() adminId: string, @Param('shopId', ObjectIdPipe) shopId: Types.ObjectId, @Body() dto: NoteDto) {
    return this.shops.setStatus(adminId, shopId.toString(), 'active', dto.note);
  }

  @Post('shops/:shopId/suspend')
  @HttpCode(200)
  suspend(@CurrentUserId() adminId: string, @Param('shopId', ObjectIdPipe) shopId: Types.ObjectId, @Body() dto: NoteDto) {
    return this.shops.setStatus(adminId, shopId.toString(), 'suspended', dto.note);
  }

  @Post('shops/:shopId/deactivate')
  @HttpCode(200)
  deactivate(@CurrentUserId() adminId: string, @Param('shopId', ObjectIdPipe) shopId: Types.ObjectId, @Body() dto: NoteDto) {
    return this.shops.setStatus(adminId, shopId.toString(), 'deactivated', dto.note);
  }
}
