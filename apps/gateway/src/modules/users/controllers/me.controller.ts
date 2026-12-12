import { Body, Controller, Get, Patch, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentUserId } from '@halkhata/server-core';
import { SubmitKycDto, UpdateProfileDto } from '../dto';
import { UsersService } from '../services/users.service';

/** The logged-in person's own identity data (owned by the gateway). */
@ApiTags('Me (profile & KYC)')
@Controller('v1/me')
export class MeController {
  constructor(private readonly users: UsersService) {}

  @Get()
  me(@CurrentUserId() userId: string) {
    return this.users.get(userId);
  }

  @Patch('profile')
  updateProfile(@CurrentUserId() userId: string, @Body() dto: UpdateProfileDto) {
    return this.users.updateProfile(userId, dto);
  }

  @Put('kyc')
  submitKyc(@CurrentUserId() userId: string, @Body() dto: SubmitKycDto) {
    return this.users.submitKyc(userId, dto);
  }
}
