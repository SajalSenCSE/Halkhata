import { Controller, Get, HttpStatus, Inject, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { InjectConnection } from '@nestjs/mongoose';
import type { Response } from 'express';
import Redis from 'ioredis';
import { Connection } from 'mongoose';
import { ENV, Public, RabbitMqService } from '@halkhata/server-core';
import type { GatewayEnv } from '../../config/env';
import { REDIS } from '../../redis/redis.module';

/**
 * GET /v1/health: the gateway's own dependencies, plus whether each downstream service
 * answers its /health. One place to see if the whole system is up.
 */
@ApiTags('Health')
@Controller('v1/health')
@Public()
export class HealthController {
  constructor(
    @InjectConnection() private readonly mongo: Connection,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly rabbit: RabbitMqService,
    @Inject(ENV) private readonly env: GatewayEnv,
  ) {}

  @Get()
  async check(@Res({ passthrough: true }) res: Response) {
    const up = (ok: boolean) => (ok ? 'up' : 'down');
    const ping = (url: string) =>
      fetch(`${url}/health`, { signal: AbortSignal.timeout(2000) })
        .then((r) => up(r.ok))
        .catch(() => 'down');

    const [mongo, redis, shopService, customerService, adminService] = await Promise.all([
      this.mongo.db?.admin().ping().then(() => 'up').catch(() => 'down') ?? 'down',
      this.redis.ping().then(() => 'up').catch(() => 'down'),
      ping(this.env.SHOP_SERVICE_URL),
      ping(this.env.CUSTOMER_SERVICE_URL),
      ping(this.env.ADMIN_SERVICE_URL),
    ]);
    const deps = { mongo, redis, rabbitmq: up(this.rabbit.isConnected) };
    const services = { shopService, customerService, adminService };
    const ok = Object.values(deps).every((v) => v === 'up');
    res.status(ok ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE);
    return { status: ok ? 'ok' : 'degraded', service: 'gateway', ...deps, services };
  }
}
