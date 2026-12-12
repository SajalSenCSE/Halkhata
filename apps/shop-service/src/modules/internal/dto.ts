import { IsIn, IsMongoId, IsOptional, IsString, MaxLength } from 'class-validator';
import { PageQueryDto, Trim } from '@halkhata/server-core';

/** customer-service always says which user it is acting for; ownership is checked here. */
export class ForUserQuery {
  @IsMongoId() userId!: string;
}

export class ForUserPageQuery extends PageQueryDto {
  @IsMongoId() userId!: string;
}

export class AdminShopsQuery extends PageQueryDto {
  @IsOptional() @IsIn(['trial', 'active', 'past_due', 'suspended', 'deactivated'])
  status?: 'trial' | 'active' | 'past_due' | 'suspended' | 'deactivated';
  @IsOptional() @Trim() @IsString() @MaxLength(60) q?: string;
}

export class ShopVerificationDto {
  @IsIn(['verified', 'rejected']) decision!: 'verified' | 'rejected';
  @IsOptional() @Trim() @IsString() @MaxLength(300) note?: string;
}

export class ShopStatusDto {
  @IsIn(['trial', 'active', 'past_due', 'suspended', 'deactivated'])
  status!: 'trial' | 'active' | 'past_due' | 'suspended' | 'deactivated';
}
