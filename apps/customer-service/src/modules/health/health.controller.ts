import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { InjectConnection } from '@nestjs/mongoose';
import type { Response } from 'express';
import { Connection } from 'mongoose';
import { Public } from '@halkhata/server-core';

@ApiTags('Health')
@Controller('health')
@Public()
export class HealthController {
  constructor(@InjectConnection() private readonly mongo: Connection) {}

  @Get()
  async check(@Res({ passthrough: true }) res: Response) {
    const mongo = await (this.mongo.db?.admin().ping().then(() => 'up').catch(() => 'down') ?? 'down');
    res.status(mongo === 'up' ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE);
    return { status: mongo === 'up' ? 'ok' : 'degraded', service: 'customer-service', mongo };
  }
}
