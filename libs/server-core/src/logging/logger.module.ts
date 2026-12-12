import { DynamicModule } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import type { IncomingMessage } from 'node:http';

/**
 * Structured JSON logs (pretty in development, silent in tests). Every line carries the
 * request id, and the same id is forwarded to downstream services, so one user action
 * can be traced across the gateway and all services.
 */
export function createLoggerModule(service: string, nodeEnv: string): DynamicModule {
  const isDev = nodeEnv === 'development';
  return LoggerModule.forRoot({
    pinoHttp: {
      level: nodeEnv === 'test' ? 'silent' : isDev ? 'debug' : 'info',
      base: { service },
      genReqId: (req: IncomingMessage & { id?: string }) => req.id ?? 'unknown',
      // Never write secrets or personal data to logs.
      redact: {
        paths: [
          'req.headers.authorization',
          'req.headers.cookie',
          'req.headers["x-service-token"]',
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
      autoLogging: { ignore: (req) => (req.url ?? '').endsWith('/health') },
    },
  });
}
