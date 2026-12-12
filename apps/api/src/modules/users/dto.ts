import { Transform } from 'class-transformer';
import { IsDateString, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class UpdateProfileDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) name?: string;
  @IsOptional() @IsIn(['bn', 'en']) locale?: 'bn' | 'en';
}

/**
 * NID: 10 or 17 digits (old cards have 13 or 17). Birth registration number: 17 digits.
 * Scans are uploaded separately; their storage keys are attached here once uploads exist.
 */
export class SubmitKycDto {
  @IsIn(['nid', 'birth_certificate']) docType!: 'nid' | 'birth_certificate';

  @Transform(({ value }) => (typeof value === 'string' ? value.replace(/[\s-]/g, '') : value))
  @Matches(/^(\d{10}|\d{13}|\d{17})$/, { message: 'number must be 10, 13 or 17 digits' })
  number!: string;

  @IsString() @MinLength(2) @MaxLength(120) nameOnDoc!: string;
  @IsDateString() dob!: string;
  @IsOptional() @IsString() @MaxLength(300) frontFileKey?: string;
  @IsOptional() @IsString() @MaxLength(300) backFileKey?: string;
}
