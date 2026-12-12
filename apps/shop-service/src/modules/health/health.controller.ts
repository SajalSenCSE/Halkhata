import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { InjectConnection } from '@nestjs/mongoose';
import type { Response } from 'express';
import { Connection } from 'mongoose';
import { Public, RabbitMqService } from '@halkhata/server-core';

/** GET /health: used by the gateway and uptime checks (not exposed through the gateway). */
@ApiTags('Health')
@Controller('health')
@Public()
export class HealthController {
  constructor(
    @InjectConnection() private readonly mongo: Connection,
    private readonly rabbit: RabbitMqService,
  ) {}

  @Get()
  async check(@Res({ passthrough: true }) res: Response) {
    const mongo = await (this.mongo.db?.admin().ping().then(() => 'up').catch(() => 'down') ?? 'down');
    const rabbitmq = this.rabbit.isConnected ? 'up' : 'down';
    const ok = mongo === 'up';
    res.status(ok ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE);
    return { status: ok ? 'ok' : 'degraded', service: 'shop-service', mongo, rabbitmq };
  }
}
