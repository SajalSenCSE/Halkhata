import { Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import type { IncomingMessage } from 'node:http';
import { ConfigModule } from './config/config.module';
import { parseEnv } from './config/env';
import { DatabaseModule } from './database/database.module';
import { ModelsModule } from './database/models.module';
import { RedisModule } from './redis/redis.module';
import { AuthModule } from './modules/auth/auth.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { CustomersModule } from './modules/customers/customers.module';
import { FinanceModule } from './modules/finance/finance.module';
import { PlatformModule } from './modules/platform/platform.module';
import { ReportsModule } from './modules/reports/reports.module';
import { HealthController } from './modules/health/health.controller';
import { ShopsModule } from './modules/shops/shops.module';
import { UsersModule } from './modules/users/users.module';

const nodeEnv = parseEnv().NODE_ENV;
const isDev = nodeEnv === 'development';

@Module({
  imports: [
    ConfigModule,
    LoggerModule.forRoot({
      pinoHttp: {
        level: nodeEnv === 'test' ? 'silent' : isDev ? 'debug' : 'info',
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
    ModelsModule,
    RedisModule,
    PlatformModule,
    UsersModule,
    AuthModule,
    ShopsModule,
    CatalogModule,
    FinanceModule,
    CustomersModule,
    ReportsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
