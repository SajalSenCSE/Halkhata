import { Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import type { IncomingMessage } from 'node:http';
import { ConfigModule } from './config/config.module';
import { parseEnv } from './config/env';
import { DatabaseModule } from './database/database.module';
import { RedisModule } from './redis/redis.module';
import { AuthModule } from './modules/auth/auth.module';
import { HealthController } from './modules/health/health.controller';
import { ShopsModule } from './modules/shops/shops.module';
import { UsersModule } from './modules/users/users.module';

const isDev = parseEnv().NODE_ENV !== 'production';

@Module({
  imports: [
    ConfigModule,
    LoggerModule.forRoot({
      pinoHttp: {
        level: isDev ? 'debug' : 'info',
        // The request id is assigned earlier, in main.ts, so logs and error responses share it.
        genReqId: (req: IncomingMessage & { id?: string }) => req.id ?? 'unknown',
        // Never write secrets or personal data to logs.
        redact: {
          paths: [
            'req.headers.authorization',
            'req.headers.cookie',
            'res.headers["set-cookie"]',
            '*.password',
            '*.newPassword',
            '*.otp',
            '*.number',
            '*.accessToken',
            '*.refreshToken',
          ],
          censor: '[REDACTED]',
        },
        transport: isDev ? { target: 'pino-pretty', options: { singleLine: true } } : undefined,
        autoLogging: { ignore: (req) => req.url === '/v1/health' },
      },
    }),
    DatabaseModule,
    RedisModule,
    UsersModule,
    AuthModule,
    ShopsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
