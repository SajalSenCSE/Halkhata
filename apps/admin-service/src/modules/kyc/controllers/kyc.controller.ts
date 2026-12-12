import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Types } from 'mongoose';
import { Actors, CurrentUserId, ObjectIdPipe } from '@halkhata/server-core';
import { KycQueueQuery, RejectDto } from '../../dto';
import { KycReviewService } from '../services/kyc-review.service';

@ApiTags('Admin: KYC review')
@Controller('v1/admin/kyc')
@Actors('admin')
export class KycController {
  constructor(private readonly kyc: KycReviewService) {}

  @Get()
  queue(@Query() query: KycQueueQuery) {
    return this.kyc.queue(query.status, query.after);
  }

  @Get(':userId')
  get(@Param('userId', ObjectIdPipe) userId: Types.ObjectId) {
    return this.kyc.get(userId.toString());
  }

  @Post(':userId/verify')
  @HttpCode(200)
  verify(@CurrentUserId() adminId: string, @Param('userId', ObjectIdPipe) userId: Types.ObjectId) {
    return this.kyc.verify(adminId, userId.toString());
  }

  @Post(':userId/reject')
  @HttpCode(200)
  reject(
    @CurrentUserId() adminId: string,
    @Param('userId', ObjectIdPipe) userId: Types.ObjectId,
    @Body() dto: RejectDto,
  ) {
    return this.kyc.reject(adminId, userId.toString(), dto.reason);
  }
}
