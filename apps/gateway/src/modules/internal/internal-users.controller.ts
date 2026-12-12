import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { InternalServiceGuard, ObjectIdPipe, Public } from '@halkhata/server-core';
import { Types } from 'mongoose';
import { KycQueueQuery, KycReviewDto } from '../users/dto';
import { UsersService } from '../users/services/users.service';

/**
 * Service-to-service API. Not reachable through the public proxy, and protected by the
 * shared service token. Used by shop-service (KYC check before creating a shop) and
 * admin-service (KYC review queue).
 */
@ApiExcludeController()
@Controller('internal/users')
@Public()
@UseGuards(InternalServiceGuard)
export class InternalUsersController {
  constructor(private readonly users: UsersService) {}

  @Get('kyc-queue')
  kycQueue(@Query() query: KycQueueQuery) {
    return this.users.kycQueue(query.status ?? 'pending', query.after);
  }

  @Get(':userId')
  get(@Param('userId', ObjectIdPipe) userId: Types.ObjectId) {
    return this.users.get(userId.toString());
  }

  @Post(':userId/kyc-review')
  review(@Param('userId', ObjectIdPipe) userId: Types.ObjectId, @Body() dto: KycReviewDto) {
    return this.users.reviewKyc(userId.toString(), dto.decision, dto.reason);
  }
}
