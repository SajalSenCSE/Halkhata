import { Inject, Injectable, Logger } from '@nestjs/common';
import Redis from 'ioredis';
import { maskEmail, maskPhone } from '@halkhata/shared';
import { ENV, Env } from '../../config/env';
import { DomainError, TooManyRequestsError } from '../../common/errors';
import { randomDigits, sha256 } from '../../common/crypto';
import { REDIS } from '../../redis/redis.module';

export type OtpPurpose = 'register' | 'login' | 'reset_password' | 'verify_contact';

/** Limits that protect against SMS-pumping fraud and brute force. */
const PER_IDENTIFIER_PER_HOUR = 5;
const PER_IP_PER_HOUR = 30;
const RESEND_COOLDOWN_SECONDS = 60;

/**
 * One-time codes live only in Redis (with a TTL), hashed, with an attempt counter.
 * In development the code is written to the log instead of being sent.
 */
@Injectable()
export class OtpService {
  private readonly logger = new Logger(OtpService.name);

  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async issue(purpose: OtpPurpose, identifier: string, ip: string): Promise<{ expiresIn: number }> {
    await this.enforceRateLimits(identifier, ip);

    const code = randomDigits(6);
    const key = this.key(purpose, identifier);
    await this.redis
      .multi()
      .hset(key, { hash: sha256(`${key}:${code}`), attempts: 0 })
      .expire(key, this.env.OTP_TTL_SECONDS)
      .set(`otp:cooldown:${identifier}`, '1', 'EX', RESEND_COOLDOWN_SECONDS)
      .exec();

    const masked = identifier.includes('@') ? maskEmail(identifier) : maskPhone(identifier);
    if (this.env.NODE_ENV === 'production') {
      // Delivery goes through the notification worker (Phase 4).
      this.logger.log(`OTP issued for ${masked} (${purpose})`);
    } else {
      this.logger.warn(`[DEV ONLY] OTP for ${masked} (${purpose}): ${code}`);
    }
    return { expiresIn: this.env.OTP_TTL_SECONDS };
  }

  /** Verifies and consumes the code. Throws on a wrong, expired or over-tried code. */
  async verify(purpose: OtpPurpose, identifier: string, code: string): Promise<void> {
    const key = this.key(purpose, identifier);
    const stored = await this.redis.hgetall(key);
    if (!stored.hash) {
      throw new DomainError('OTP_EXPIRED', 'The code has expired. Please request a new one.');
    }
    const attempts = await this.redis.hincrby(key, 'attempts', 1);
    if (attempts > this.env.OTP_MAX_ATTEMPTS) {
      await this.redis.del(key);
      throw new DomainError('OTP_TOO_MANY_ATTEMPTS', 'Too many wrong attempts. Request a new code.');
    }
    if (stored.hash !== sha256(`${key}:${code}`)) {
      throw new DomainError('OTP_INVALID', 'The code is not correct.');
    }
    await this.redis.del(key);
  }

  private key(purpose: OtpPurpose, identifier: string): string {
    return `otp:${purpose}:${identifier}`;
  }

  private async enforceRateLimits(identifier: string, ip: string): Promise<void> {
    if (await this.redis.exists(`otp:cooldown:${identifier}`)) {
      throw new TooManyRequestsError('Please wait a minute before requesting another code.');
    }
    const hour = Math.floor(Date.now() / 3_600_000);
    const idKey = `rl:otp:id:${identifier}:${hour}`;
    const ipKey = `rl:otp:ip:${ip}:${hour}`;
    const results = await this.redis
      .multi()
      .incr(idKey)
      .expire(idKey, 3600)
      .incr(ipKey)
      .expire(ipKey, 3600)
      .exec();
    const idCount = Number(results?.[0]?.[1] ?? 0);
    const ipCount = Number(results?.[2]?.[1] ?? 0);
    if (idCount > PER_IDENTIFIER_PER_HOUR || ipCount > PER_IP_PER_HOUR) {
      throw new TooManyRequestsError();
    }
  }
}
