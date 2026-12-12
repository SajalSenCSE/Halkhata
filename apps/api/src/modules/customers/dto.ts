import { Transform, Type } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { MAX_AMOUNT_POISHA } from '@halkhata/shared';
import { PageQueryDto } from '../../common/pagination';
import {
  E164_BD,
  EMAIL_MSG,
  EMAIL_RE,
  PHONE_MSG,
  ToBoolean,
  ToEmail,
  ToPhone,
  Trim,
} from '../../common/transformers';

export class CustomerIdDocDto {
  @IsIn(['nid', 'birth_certificate']) type!: 'nid' | 'birth_certificate';
  @Transform(({ value }) => (typeof value === 'string' ? value.replace(/[\s-]/g, '') : value))
  @Matches(/^(\d{10}|\d{13}|\d{17})$/, { message: 'number must be 10, 13 or 17 digits' })
  number!: string;
}

/** A phone or an email is required so the customer can be notified and can claim their account. */
export class CreateCustomerDto {
  @Trim() @IsString() @MinLength(1) @MaxLength(120) displayName!: string;
  @IsOptional() @ToPhone() @Matches(E164_BD, { message: PHONE_MSG }) phone?: string;
  @IsOptional() @ToEmail() @Matches(EMAIL_RE, { message: EMAIL_MSG }) email?: string;
  @IsOptional() @Trim() @IsString() @MaxLength(300) address?: string;
  @IsOptional() @Trim() @IsString() @MaxLength(500) note?: string;
  /** Poisha; omit to use the shop default, 0 = no limit. */
  @IsOptional() @IsInt() @Min(0) @Max(MAX_AMOUNT_POISHA) creditLimit?: number;
  /** Due carried over from the paper book (D9), in poisha. */
  @IsOptional() @IsInt() @Min(0) @Max(MAX_AMOUNT_POISHA) openingBalance?: number;
  /** When that due arose (defaults to now). Used as its date for FIFO. */
  @ValidateIf((o: CreateCustomerDto) => o.openingBalanceDate !== undefined)
  @IsDateString()
  openingBalanceDate?: string;
  @IsOptional() @ValidateNested() @Type(() => CustomerIdDocDto) idDoc?: CustomerIdDocDto;
}

export class UpdateCustomerDto {
  @IsOptional() @Trim() @IsString() @MinLength(1) @MaxLength(120) displayName?: string;
  @IsOptional() @ToPhone() @Matches(E164_BD, { message: PHONE_MSG }) phone?: string;
  @IsOptional() @ToEmail() @Matches(EMAIL_RE, { message: EMAIL_MSG }) email?: string;
  @IsOptional() @Trim() @IsString() @MaxLength(300) address?: string;
  @IsOptional() @Trim() @IsString() @MaxLength(500) note?: string;
  /** null = back to the shop default. */
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsInt() @Min(0) @Max(MAX_AMOUNT_POISHA)
  creditLimit?: number | null;
  @IsOptional() @ValidateNested() @Type(() => CustomerIdDocDto) idDoc?: CustomerIdDocDto;
}

export class ListCustomersQuery extends PageQueryDto {
  /** Name prefix or phone digits (e.g. "rah" or "01712"). */
  @IsOptional() @Trim() @IsString() @MaxLength(60) q?: string;
  @IsOptional() @ToBoolean() @IsIn([true, false]) hasDue?: boolean;
  @IsOptional() @IsIn(['active', 'inactive']) status?: 'active' | 'inactive';
  /** name = A–Z, balance = highest due first, recent = newest first. */
  @IsOptional() @IsIn(['name', 'balance', 'recent']) sort?: 'name' | 'balance' | 'recent';
}

export class LookupQuery {
  @ToPhone() @Matches(E164_BD, { message: PHONE_MSG }) phone!: string;
}

export class SetStatusDto {
  @IsIn(['active', 'inactive']) status!: 'active' | 'inactive';
}

