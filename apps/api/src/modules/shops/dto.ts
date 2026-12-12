import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { normalizeBdPhone, normalizeEmail } from '@halkhata/shared';

export class AddressDto {
  @IsString() @MinLength(3) @MaxLength(200) line!: string;
  @IsOptional() @IsString() @MaxLength(100) area?: string;
  @IsOptional() @IsString() @MaxLength(100) upazila?: string;
  @IsString() @MinLength(2) @MaxLength(100) district!: string;
  @IsOptional() @IsString() @MaxLength(100) division?: string;
  @IsOptional() @Matches(/^\d{4}$/, { message: 'postCode must be 4 digits' }) postCode?: string;
}

export class DocumentRefDto {
  @IsOptional() @IsString() @MaxLength(50) number?: string;
  @IsOptional() @IsString() @MaxLength(300) fileKey?: string;
}

export class DocumentsDto {
  @IsOptional() @ValidateNested() @Type(() => DocumentRefDto) tradeLicense?: DocumentRefDto;
  @IsOptional() @ValidateNested() @Type(() => DocumentRefDto) tin?: DocumentRefDto;
}

/** Mandatory: name + address. Trade licence and TIN are optional (D8). */
export class CreateShopDto {
  @IsString() @MinLength(2) @MaxLength(120) name!: string;
  @ValidateNested() @Type(() => AddressDto) address!: AddressDto;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? (normalizeBdPhone(value) ?? '') : value))
  @Matches(/^\+8801[3-9]\d{8}$/, { message: 'phone must be a valid Bangladesh mobile number' })
  phone?: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? (normalizeEmail(value) ?? '') : value))
  @Matches(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, { message: 'email must be valid' })
  email?: string;

  @IsOptional() @IsString() @MaxLength(60) businessType?: string;
  @IsOptional() @ValidateNested() @Type(() => DocumentsDto) documents?: DocumentsDto;
}

export class UpdateShopSettingsDto {
  @IsOptional() @IsInt() @Min(0) defaultCreditLimit?: number;
  @IsOptional() @IsIn(['warn', 'block']) creditPolicy?: 'warn' | 'block';
  @IsOptional() @Matches(/^[A-Z0-9]{1,8}$/, { message: 'invoicePrefix: 1-8 capital letters/digits' })
  invoicePrefix?: string;
  @IsOptional() @IsInt() @Min(1) @Max(90) reminderDays?: number;
  @IsOptional() @IsIn([true, false]) smsEnabled?: boolean;
  @IsOptional() @IsIn(['bn', 'en']) smsLanguage?: 'bn' | 'en';
}

export class UpdateShopDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) name?: string;
  @IsOptional() @ValidateNested() @Type(() => AddressDto) address?: AddressDto;
  @IsOptional() @IsString() @MaxLength(60) businessType?: string;
  @IsOptional() @ValidateNested() @Type(() => DocumentsDto) documents?: DocumentsDto;
  @IsOptional() @ValidateNested() @Type(() => UpdateShopSettingsDto) settings?: UpdateShopSettingsDto;
}
