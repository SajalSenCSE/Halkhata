import { Controller, Get, HttpStatus, Inject, Res } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import type { Response } from 'express';
import Redis from 'ioredis';
import { Connection } from 'mongoose';
import { REDIS } from '../../redis/redis.module';
import { Public } from '../auth/auth.guard';

/** Liveness/readiness for load balancers and uptime checks. */
@Controller('health')
@Public()
export class HealthController {
  constructor(
    @InjectConnection() private readonly mongo: Connection,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  @Get()
  async check(@Res({ passthrough: true }) res: Response) {
    const [mongo, redis] = await Promise.all([
      this.mongo.db
        ?.admin()
        .ping()
        .then(() => 'up')
        .catch(() => 'down') ?? 'down',
      this.redis
        .ping()
        .then(() => 'up')
        .catch(() => 'down'),
    ]);
    const ok = mongo === 'up' && redis === 'up';
    res.status(ok ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE);
    return { status: ok ? 'ok' : 'degraded', mongo, redis };
  }
}
