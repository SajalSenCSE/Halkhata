import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import { normalizeBdPhone, normalizeEmail, USER_REGISTERED, type UserRegisteredData } from '@halkhata/shared';
import {
  DomainError,
  ENV,
  hashPassword,
  randomToken,
  UnauthorizedError,
  verifyPassword,
  withTransaction,
} from '@halkhata/server-core';
import type { GatewayEnv } from '../../../config/env';
import { OutboxRepository } from '../../events/gateway-outbox';
import { UserRepository } from '../../users/repositories/user.repository';
import { toPublicUser } from '../../users/services/users.service';
import { LoginDto, RegisterDto, RequestOtpDto, ResetPasswordDto } from '../dto';
import { OtpService } from './otp.service';
import { TokenService } from './token.service';

interface ClientInfo {
  ip: string;
  userAgent?: string;
}

/** Sign-up, login and password reset for users (customers and shop owners alike). */
@Injectable()
export class AuthService {
  /** A real argon2id hash of a random string, so failed logins take as long as successful ones. */
  private readonly dummyHash = hashPassword(randomToken());

  constructor(
    private readonly users: UserRepository,
    private readonly outbox: OutboxRepository,
    private readonly otp: OtpService,
    private readonly tokens: TokenService,
    @InjectConnection() private readonly connection: Connection,
    @Inject(ENV) private readonly env: GatewayEnv,
  ) {}

  async requestOtp(dto: RequestOtpDto, ip: string) {
    const identifier = requireIdentifier(dto.phone, dto.email);
    const exists = await this.users.existsByIdentifier(identifier);
    if (dto.purpose === 'register' && exists) {
      throw new DomainError('ACCOUNT_EXISTS', 'An account already exists. Please log in.', HttpStatus.CONFLICT);
    }
    // Same answer whether or not the account exists, so this can't reveal who is registered.
    if (dto.purpose === 'reset_password' && !exists) return { expiresIn: this.env.OTP_TTL_SECONDS };
    return this.otp.issue(dto.purpose, identifier, ip);
  }

  /**
   * Creates the user and, in the same transaction, a "user.registered" event so shops
   * that already recorded this verified phone/email can link their customer records.
   */
  async register(dto: RegisterDto, client: ClientInfo) {
    const identifier = requireIdentifier(dto.phone, dto.email);
    await this.otp.verify('register', identifier, dto.otp);
    const passwordHash = await hashPassword(dto.password);
    const now = new Date();
    const verifiedByPhone = Boolean(dto.phone);

    const user = await withTransaction(this.connection, async (session) => {
      const created = await this.users.create(
        {
          phone: dto.phone,
          phoneVerifiedAt: verifiedByPhone ? now : undefined,
          email: dto.email,
          emailVerifiedAt: !verifiedByPhone && dto.email ? now : undefined,
          passwordHash,
          name: dto.name.trim(),
          locale: dto.locale ?? 'bn',
          lastLoginAt: now,
        },
        session,
      );
      const data: UserRegisteredData = {
        userId: created._id.toString(),
        verifiedPhone: verifiedByPhone ? (dto.phone ?? null) : null,
        verifiedEmail: !verifiedByPhone ? (dto.email ?? null) : null,
      };
      await this.outbox.add(session, { type: USER_REGISTERED, aggregateId: created._id, payload: { ...data } });
      return created;
    });

    const tokens = await this.tokens.startSession(user._id, 'user', client);
    return { user: toPublicUser(user), tokens };
  }

  async login(dto: LoginDto, client: ClientInfo) {
    const identifier = normalizeBdPhone(dto.identifier) ?? normalizeEmail(dto.identifier);
    const user = identifier ? await this.users.findByIdentifier(identifier, true) : null;
    const ok = await verifyPassword(dto.password, user?.passwordHash ?? (await this.dummyHash));
    if (!user || !ok) throw new UnauthorizedError('INVALID_CREDENTIALS', 'Phone/email or password is incorrect');
    if (user.status !== 'active') throw new UnauthorizedError('ACCOUNT_DISABLED', 'This account is disabled');

    await this.users.touchLogin(user._id);
    const tokens = await this.tokens.startSession(user._id, 'user', client);
    return { user: toPublicUser(user), tokens };
  }

  async refresh(refreshToken: string | undefined, client: ClientInfo) {
    const { subjectId, tokens } = await this.tokens.rotate(refreshToken, 'user', client);
    const user = await this.users.findById(subjectId);
    if (!user || user.status !== 'active') {
      await this.tokens.revokeAll(subjectId);
      throw new UnauthorizedError('ACCOUNT_DISABLED', 'This account is disabled');
    }
    return tokens;
  }

  logout(refreshToken: string | undefined) {
    return this.tokens.revoke(refreshToken);
  }

  async resetPassword(dto: ResetPasswordDto): Promise<void> {
    const identifier = normalizeBdPhone(dto.identifier) ?? normalizeEmail(dto.identifier);
    if (!identifier) throw new DomainError('OTP_INVALID', 'The code is not correct.');
    await this.otp.verify('reset_password', identifier, dto.otp);
    const user = await this.users.findByIdentifier(identifier);
    if (!user) throw new DomainError('OTP_INVALID', 'The code is not correct.');
    await this.users.setPassword(user._id, await hashPassword(dto.newPassword));
    await this.tokens.revokeAll(user._id); // log out every device
  }
}

function requireIdentifier(phone?: string, email?: string): string {
  const identifier = phone || email;
  if (!identifier) {
    throw new DomainError('IDENTIFIER_REQUIRED', 'Give a phone number or an email address', HttpStatus.BAD_REQUEST);
  }
  return identifier;
}

