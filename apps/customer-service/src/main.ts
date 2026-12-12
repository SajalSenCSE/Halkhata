import 'reflect-metadata';
import { loadDotEnv } from '@halkhata/server-core';

// Load .env before AppModule is imported (it reads the environment at import time).
loadDotEnv();

import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import { configureApp, ENV, setupSwagger } from '@halkhata/server-core';
import { AppModule } from './app.module';
import type { CustomerEnv } from './config/env';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));
  // No CORS: browsers only talk to the gateway.
  configureApp(app);
  setupSwagger(app, 'Halkhata customer-service', 'The customer app: my dues at every shop. Normally reached through the gateway on :3000.');
  const env = app.get<CustomerEnv>(ENV);
  await app.listen(env.PORT);
  app.get(Logger).log(`customer-service listening on http://localhost:${env.PORT}`);
}

if (require.main === module) {
  void bootstrap();
}
