import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { randomUUID } from 'node:crypto';
import { normalizeBdPhone, normalizeEmail } from '@halkhata/shared';
import { ENV, Env } from '../../config/env';
import { DomainError, UnauthorizedError } from '../../common/errors';
import { hashPassword, randomToken, sha256, verifyPassword } from '../../common/crypto';
import { User, UserDocument } from '../users/user.schema';
import { Session } from './session.schema';
import { OtpService } from './otp.service';
import { LoginDto, RegisterDto, RequestOtpDto, ResetPasswordDto } from './dto';

export interface AccessTokenPayload {
  sub: string;
  typ: 'user';
  sid: string;
}

export interface IssuedTokens {
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
  refreshExpiresAt: Date;
}

interface ClientInfo {
  ip: string;
  userAgent?: string;
}

@Injectable()
export class AuthService {
  /** A real argon2id hash of a random string, so failed logins take as long as successful ones. */
  private readonly dummyHash = hashPassword(randomToken());

  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(Session.name) private readonly sessions: Model<Session>,
    private readonly otp: OtpService,
    private readonly jwt: JwtService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async requestOtp(dto: RequestOtpDto, ip: string) {
    const identifier = this.requireIdentifier(dto.phone, dto.email);
    if (dto.purpose === 'register' && (await this.findByIdentifier(identifier))) {
      throw new DomainError('ACCOUNT_EXISTS', 'An account already exists. Please log in.', HttpStatus.CONFLICT);
    }
    // For password reset we respond the same whether or not the account exists,
    // so the endpoint can't be used to discover who has an account.
    if (dto.purpose === 'reset_password' && !(await this.findByIdentifier(identifier))) {
      return { expiresIn: this.env.OTP_TTL_SECONDS };
    }
    return this.otp.issue(dto.purpose, identifier, ip);
  }

  async register(dto: RegisterDto, client: ClientInfo) {
    const identifier = this.requireIdentifier(dto.phone, dto.email);
    await this.otp.verify('register', identifier, dto.otp);

    const now = new Date();
    const verifiedByPhone = Boolean(dto.phone);
    const user = await this.users.create({
      phone: dto.phone,
      phoneVerifiedAt: verifiedByPhone ? now : undefined,
      email: dto.email,
      emailVerifiedAt: !verifiedByPhone && dto.email ? now : undefined,
      passwordHash: await hashPassword(dto.password),
      name: dto.name.trim(),
      locale: dto.locale ?? 'bn',
      lastLoginAt: now,
    });
    // Phase 3: link shop_customers records that use this verified phone/email.
    const tokens = await this.startSession(user._id, client);
    return { user: this.toPublicUser(user), tokens };
  }

  async login(dto: LoginDto, client: ClientInfo) {
    const identifier = this.parseIdentifier(dto.identifier);
    const user = identifier
      ? await this.users.findOne(this.identifierFilter(identifier)).select('+passwordHash')
      : null;
    // Always run a hash check so response time doesn't reveal whether the account exists.
    const ok = await verifyPassword(dto.password, user?.passwordHash ?? (await this.dummyHash));
    if (!user || !ok) {
      throw new UnauthorizedError('INVALID_CREDENTIALS', 'Phone/email or password is incorrect');
    }
    if (user.status !== 'active') {
      throw new UnauthorizedError('ACCOUNT_DISABLED', 'This account is disabled');
    }
    user.lastLoginAt = new Date();
    await user.save();
    const tokens = await this.startSession(user._id, client);
    return { user: this.toPublicUser(user), tokens };
  }

  /**
   * Rotates a refresh token. The atomic "revoke only if not yet revoked" update makes
   * two parallel refreshes with the same token impossible: exactly one wins.
   */
  async refresh(refreshToken: string | undefined, client: ClientInfo): Promise<IssuedTokens> {
    if (!refreshToken) throw new UnauthorizedError('REFRESH_MISSING', 'Please log in again');
    const tokenHash = sha256(refreshToken);

    const rotated = await this.sessions.findOneAndUpdate(
      { tokenHash, revokedAt: { $exists: false }, expiresAt: { $gt: new Date() } },
      { $set: { revokedAt: new Date(), revokedReason: 'rotated' } },
    );
    if (!rotated) {
      const existing = await this.sessions.findOne({ tokenHash });
      if (existing?.revokedReason === 'rotated') {
        // A token that was already used came back: assume it was stolen.
        await this.sessions.updateMany(
          { familyId: existing.familyId, revokedAt: { $exists: false } },
          { $set: { revokedAt: new Date(), revokedReason: 'reuse_detected' } },
        );
      }
      throw new UnauthorizedError('REFRESH_INVALID', 'Please log in again');
    }

    const user = await this.users.findById(rotated.userId);
    if (!user || user.status !== 'active') {
      throw new UnauthorizedError('ACCOUNT_DISABLED', 'This account is disabled');
    }
    return this.issueTokens(rotated.userId, rotated.familyId, client);
  }

  async logout(refreshToken: string | undefined): Promise<void> {
    if (!refreshToken) return;
    await this.sessions.updateOne(
      { tokenHash: sha256(refreshToken), revokedAt: { $exists: false } },
      { $set: { revokedAt: new Date(), revokedReason: 'logout' } },
    );
  }

  async resetPassword(dto: ResetPasswordDto): Promise<void> {
    const identifier = this.parseIdentifier(dto.identifier);
    if (!identifier) throw new DomainError('OTP_INVALID', 'The code is not correct.');
    await this.otp.verify('reset_password', identifier, dto.otp);
    const user = await this.users.findOne(this.identifierFilter(identifier));
    if (!user) throw new DomainError('OTP_INVALID', 'The code is not correct.');
    user.passwordHash = await hashPassword(dto.newPassword);
    await user.save();
    // Log out every device after a password change.
    await this.sessions.updateMany(
      { userId: user._id, revokedAt: { $exists: false } },
      { $set: { revokedAt: new Date(), revokedReason: 'logout' } },
    );
  }

  async verifyAccessToken(token: string): Promise<AccessTokenPayload> {
    try {
      const payload = await this.jwt.verifyAsync<AccessTokenPayload>(token);
      if (payload.typ !== 'user') throw new Error('wrong token type');
      return payload;
    } catch {
      throw new UnauthorizedError('TOKEN_INVALID', 'Your session has expired');
    }
  }

  toPublicUser(user: UserDocument) {
    return {
      id: user._id.toString(),
      name: user.name,
      phone: user.phone ?? null,
      email: user.email ?? null,
      phoneVerified: Boolean(user.phoneVerifiedAt),
      emailVerified: Boolean(user.emailVerifiedAt),
      locale: user.locale,
      kycStatus: user.kyc?.status ?? 'none',
    };
  }

  private async startSession(userId: Types.ObjectId, client: ClientInfo): Promise<IssuedTokens> {
    return this.issueTokens(userId, randomUUID(), client);
  }

  private async issueTokens(
    userId: Types.ObjectId,
    familyId: string,
    client: ClientInfo,
  ): Promise<IssuedTokens> {
    const refreshToken = randomToken();
    const refreshExpiresAt = new Date(Date.now() + this.env.REFRESH_TTL_DAYS * 86_400_000);
    const session = await this.sessions.create({
      userId,
      actorType: 'user',
      familyId,
      tokenHash: sha256(refreshToken),
      expiresAt: refreshExpiresAt,
      ip: client.ip,
      userAgent: client.userAgent?.slice(0, 300),
    });
    const payload: AccessTokenPayload = { sub: userId.toString(), typ: 'user', sid: session.id };
    const accessToken = await this.jwt.signAsync(payload);
    return { accessToken, expiresIn: this.env.JWT_ACCESS_TTL_SECONDS, refreshToken, refreshExpiresAt };
  }

  private requireIdentifier(phone?: string, email?: string): string {
    const identifier = phone || email;
    if (!identifier) {
      throw new DomainError('IDENTIFIER_REQUIRED', 'Give a phone number or an email address', HttpStatus.BAD_REQUEST);
    }
    return identifier;
  }

  /** Accepts a phone number in any common format, or an email. */
  private parseIdentifier(raw: string): string | null {
    return normalizeBdPhone(raw) ?? normalizeEmail(raw);
  }

  private identifierFilter(identifier: string) {
    return identifier.includes('@') ? { email: identifier } : { phone: identifier };
  }

  private findByIdentifier(identifier: string) {
    return this.users.exists(this.identifierFilter(identifier));
  }
}

