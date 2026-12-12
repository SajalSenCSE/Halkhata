import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Types } from 'mongoose';
import { randomUUID } from 'node:crypto';
import { AccessTokenPayload, ENV, randomToken, sha256, UnauthorizedError } from '@halkhata/server-core';
import type { GatewayEnv } from '../../../config/env';
import { SessionRepository } from '../repositories/session.repository';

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

/**
 * Issues and rotates tokens for users and platform admins.
 * Access token: short-lived JWT, verified locally by every service.
 * Refresh token: opaque, stored hashed, rotated on every use with reuse detection.
 */
@Injectable()
export class TokenService {
  constructor(
    private readonly sessions: SessionRepository,
    private readonly jwt: JwtService,
    @Inject(ENV) private readonly env: GatewayEnv,
  ) {}

  startSession(subjectId: Types.ObjectId, actorType: AccessTokenPayload['typ'], client: ClientInfo) {
    return this.issue(subjectId, actorType, randomUUID(), client);
  }

  /**
   * Rotates a refresh token. If an already-rotated token is presented again, someone
   * copied it: the whole session family is revoked and the caller must log in again.
   */
  async rotate(
    refreshToken: string | undefined,
    actorType: AccessTokenPayload['typ'],
    client: ClientInfo,
  ): Promise<{ subjectId: Types.ObjectId; tokens: IssuedTokens }> {
    if (!refreshToken) throw new UnauthorizedError('REFRESH_MISSING', 'Please log in again');
    const tokenHash = sha256(refreshToken);
    const session = await this.sessions.consume(tokenHash, actorType);
    if (!session) {
      const existing = await this.sessions.findByTokenHash(tokenHash);
      if (existing?.revokedReason === 'rotated') {
        await this.sessions.revokeFamily(existing.familyId, 'reuse_detected');
      }
      throw new UnauthorizedError('REFRESH_INVALID', 'Please log in again');
    }
    const tokens = await this.issue(session.userId, actorType, session.familyId, client);
    return { subjectId: session.userId, tokens };
  }

  async revoke(refreshToken: string | undefined): Promise<void> {
    if (refreshToken) await this.sessions.revokeByTokenHash(sha256(refreshToken), 'logout');
  }

  async revokeAll(subjectId: Types.ObjectId): Promise<void> {
    await this.sessions.revokeAllForUser(subjectId, 'logout');
  }

  private async issue(
    subjectId: Types.ObjectId,
    actorType: AccessTokenPayload['typ'],
    familyId: string,
    client: ClientInfo,
  ): Promise<IssuedTokens> {
    const refreshToken = randomToken();
    const refreshExpiresAt = new Date(Date.now() + this.env.REFRESH_TTL_DAYS * 86_400_000);
    const session = await this.sessions.create({
      userId: subjectId,
      actorType,
      familyId,
      tokenHash: sha256(refreshToken),
      expiresAt: refreshExpiresAt,
      ip: client.ip,
      userAgent: client.userAgent?.slice(0, 300),
    });
    const payload: AccessTokenPayload = { sub: subjectId.toString(), typ: actorType, sid: session.id };
    const accessToken = await this.jwt.signAsync(payload, {
      secret: this.env.JWT_ACCESS_SECRET,
      expiresIn: this.env.JWT_ACCESS_TTL_SECONDS,
      algorithm: 'HS256',
    });
    return { accessToken, expiresIn: this.env.JWT_ACCESS_TTL_SECONDS, refreshToken, refreshExpiresAt };
  }
}
