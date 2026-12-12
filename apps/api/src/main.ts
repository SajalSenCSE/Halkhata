import 'reflect-metadata';
import { loadDotEnv, parseEnv } from './config/env';

// Load .env before anything reads process.env (decorators in AppModule run at import time).
loadDotEnv();

import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { randomUUID } from 'node:crypto';
import { AppModule } from './app.module';
import { ProblemDetailsFilter } from './common/problem-details.filter';
import { requestContext } from './common/request-context';

/** Applies the global HTTP setup. Shared by main() and the e2e tests so both behave the same. */
export function configureApp(app: NestExpressApplication, corsOrigins: string[]): void {
  app.set('trust proxy', 1); // correct client IP behind the load balancer
  app.disable('x-powered-by');

  // A request id for every request, echoed back so users can quote it to support.
  app.use((req: Request & { id?: string }, res: Response, next: NextFunction) => {
    const incoming = req.headers['x-request-id'];
    const id = typeof incoming === 'string' && /^[\w-]{8,64}$/.test(incoming) ? incoming : randomUUID();
    req.id = id;
    res.setHeader('x-request-id', id);
    requestContext.run({ requestId: id }, () => next());
  });

  app.use(helmet());
  app.use(cookieParser());
  app.enableCors({ origin: corsOrigins, credentials: true });
  app.setGlobalPrefix('v1');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true, // strip unknown fields
      forbidNonWhitelisted: true, // …and reject requests that send them
      transform: true,
      stopAtFirstError: true,
    }),
  );
  app.useGlobalFilters(new ProblemDetailsFilter());
  app.enableShutdownHooks();
}

async function bootstrap(): Promise<void> {
  const env = parseEnv();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));
  configureApp(app, env.CORS_ORIGINS);
  await app.listen(env.API_PORT);
  app.get(Logger).log(`Halkhata API listening on http://localhost:${env.API_PORT}/v1`);
}

if (require.main === module) {
  void bootstrap();
}
