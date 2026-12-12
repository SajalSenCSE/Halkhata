import { IsEmail, IsIn, IsOptional, IsString, Length, Matches, MaxLength, MinLength } from 'class-validator';
import { E164_BD, EMAIL_MSG, EMAIL_RE, PHONE_MSG, ToEmail, ToPhone } from '@halkhata/server-core';

export class RequestOtpDto {
  @IsOptional() @ToPhone() @Matches(E164_BD, { message: PHONE_MSG }) phone?: string;
  @IsOptional() @ToEmail() @Matches(EMAIL_RE, { message: EMAIL_MSG }) email?: string;
  @IsIn(['register', 'reset_password', 'verify_contact']) purpose!:
    | 'register'
    | 'reset_password'
    | 'verify_contact';
}

export class RegisterDto {
  @IsOptional() @ToPhone() @Matches(E164_BD, { message: PHONE_MSG }) phone?: string;
  @IsOptional() @ToEmail() @Matches(EMAIL_RE, { message: EMAIL_MSG }) email?: string;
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

export class AdminLoginDto {
  @IsEmail() @MaxLength(254) email!: string;
  @IsString() @MinLength(1) @MaxLength(128) password!: string;
}
