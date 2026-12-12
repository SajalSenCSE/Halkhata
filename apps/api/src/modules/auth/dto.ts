import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, Length, Matches, MaxLength, MinLength } from 'class-validator';
import { normalizeBdPhone, normalizeEmail } from '@halkhata/shared';

/** Turns "01712-345678" into "+8801712345678" before validation; invalid input becomes "". */
const ToPhone = () =>
  Transform(({ value }) => (typeof value === 'string' ? (normalizeBdPhone(value) ?? '') : value));
const ToEmail = () =>
  Transform(({ value }) => (typeof value === 'string' ? (normalizeEmail(value) ?? '') : value));

const PHONE_MSG = 'phone must be a valid Bangladesh mobile number';
const E164_BD = /^\+8801[3-9]\d{8}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class RequestOtpDto {
  @IsOptional() @ToPhone() @Matches(E164_BD, { message: PHONE_MSG }) phone?: string;
  @IsOptional() @ToEmail() @Matches(EMAIL_RE, { message: 'email must be valid' }) email?: string;
  @IsIn(['register', 'reset_password', 'verify_contact']) purpose!:
    | 'register'
    | 'reset_password'
    | 'verify_contact';
}

export class RegisterDto {
  @IsOptional() @ToPhone() @Matches(E164_BD, { message: PHONE_MSG }) phone?: string;
  @IsOptional() @ToEmail() @Matches(EMAIL_RE, { message: 'email must be valid' }) email?: string;
  @IsString() @MinLength(2) @MaxLength(120) name!: string;
  @IsString() @MinLength(8) @MaxLength(128) password!: string;
  /** The OTP sent to the phone (or to the email if no phone was given). */
  @IsString() @Length(6, 6) otp!: string;
  @IsOptional() @IsIn(['bn', 'en']) locale?: 'bn' | 'en';
}

export class LoginDto {
  /** Phone number or email address. */
  @IsString() @MinLength(3) @MaxLength(254) identifier!: string;
  @IsString() @MinLength(1) @MaxLength(128) password!: string;
}

export class ResetPasswordDto {
  @IsString() @MinLength(3) @MaxLength(254) identifier!: string;
  @IsString() @Length(6, 6) otp!: string;
  @IsString() @MinLength(8) @MaxLength(128) newPassword!: string;
}
