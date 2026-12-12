import 'reflect-metadata';
import { loadDotEnv } from '@halkhata/server-core';

// Load .env before AppModule is imported (it reads the environment at import time).
loadDotEnv();

import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import { configureApp, ENV, setupSwagger } from '@halkhata/server-core';
import { AppModule } from './app.module';
import type { ShopEnv } from './config/env';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));
  // No CORS: browsers only talk to the gateway.
  configureApp(app);
  setupSwagger(app, 'Halkhata shop-service', 'Shops, customers, products, invoices, ledger, payments and reports. Normally reached through the gateway on :3000.');
  const env = app.get<ShopEnv>(ENV);
  await app.listen(env.PORT);
  app.get(Logger).log(`shop-service listening on http://localhost:${env.PORT}`);
}

if (require.main === module) {
  void bootstrap();
}
