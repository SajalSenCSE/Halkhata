import { IsIn, IsMongoId, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { PageQueryDto, Trim } from '@halkhata/server-core';

export class KycQueueQuery {
  @IsOptional() @IsIn(['pending', 'verified', 'rejected']) status?: 'pending' | 'verified' | 'rejected';
  @IsOptional() @IsMongoId() after?: string;
}

export class RejectDto {
  @Trim() @IsString() @MinLength(3) @MaxLength(300) reason!: string;
}

export class NoteDto {
  @IsOptional() @Trim() @IsString() @MaxLength(300) note?: string;
}

export class ShopsQuery extends PageQueryDto {
  @IsOptional() @IsIn(['trial', 'active', 'past_due', 'suspended', 'deactivated'])
  status?: 'trial' | 'active' | 'past_due' | 'suspended' | 'deactivated';
  @IsOptional() @Trim() @IsString() @MaxLength(60) q?: string;
}

export class AuditQuery extends PageQueryDto {
  @IsOptional() @IsIn(['user', 'shop']) targetType?: 'user' | 'shop';
  @IsOptional() @IsMongoId() targetId?: string;
}
