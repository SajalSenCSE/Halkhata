import 'reflect-metadata';
import { loadDotEnv } from '@halkhata/server-core';

// Load .env before AppModule is imported (it reads the environment at import time).
loadDotEnv();

import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import { configureApp, ENV } from '@halkhata/server-core';
import { AppModule } from './app.module';
import type { GatewayEnv } from './config/env';
import { setupGatewayDocs } from './modules/docs/api-docs';
import { createGatewayProxy } from './modules/proxy/proxy.middleware';

/**
 * Shared by main() and the tests. Order matters: request id + security headers first,
 * then the proxy (raw body streamed through), then body parsing for the gateway's own routes.
 */
export function setupGateway(app: NestExpressApplication): void {
  const env = app.get<GatewayEnv>(ENV);
  configureApp(app, { corsOrigins: env.CORS_ORIGINS });
  app.use(createGatewayProxy(env));
  app.useBodyParser('json', { limit: '1mb' });
  app.useBodyParser('urlencoded', { extended: false, limit: '100kb' });
  setupGatewayDocs(app, env); // http://localhost:3000/docs (development only)
}

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true, bodyParser: false });
  app.useLogger(app.get(Logger));
  setupGateway(app);
  const env = app.get<GatewayEnv>(ENV);
  await app.listen(env.PORT);
  app.get(Logger).log(`Gateway listening on http://localhost:${env.PORT}/v1`);
}

if (require.main === module) {
  void bootstrap();
}
