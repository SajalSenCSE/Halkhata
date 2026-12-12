import { Body, Controller, Get, Patch, Put } from '@nestjs/common';
import { CurrentUserId } from '../../common/current-user';
import { SubmitKycDto, UpdateProfileDto } from './dto';
import { UsersService } from './users.service';
import { UserDocument } from './user.schema';

@Controller('me')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  async me(@CurrentUserId() userId: string) {
    return toMe(await this.users.getById(userId));
  }

  @Patch('profile')
  async updateProfile(@CurrentUserId() userId: string, @Body() dto: UpdateProfileDto) {
    return toMe(await this.users.updateProfile(userId, dto));
  }

  @Put('kyc')
  async submitKyc(@CurrentUserId() userId: string, @Body() dto: SubmitKycDto) {
    return toMe(await this.users.submitKyc(userId, dto));
  }
}

function toMe(user: UserDocument) {
  return {
    id: user._id.toString(),
    name: user.name,
    phone: user.phone ?? null,
    email: user.email ?? null,
    phoneVerified: Boolean(user.phoneVerifiedAt),
    emailVerified: Boolean(user.emailVerifiedAt),
    locale: user.locale,
    notificationPrefs: user.notificationPrefs,
    kyc: {
      status: user.kyc?.status ?? 'none',
      docType: user.kyc?.docType ?? null,
      numberLast4: user.kyc?.numberLast4 ?? null,
      rejectReason: user.kyc?.rejectReason ?? null,
    },
  };
}
