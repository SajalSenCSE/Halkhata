import 'reflect-metadata';
import { loadDotEnv } from '@halkhata/server-core';

loadDotEnv();

import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { AdminAuthService } from '../modules/admin-auth/services/admin-auth.service';

/**
 * Creates a platform admin (there is no public sign-up for admins).
 * Usage: npm run create-admin -w @halkhata/gateway -- <email> <password> "<name>"
 */
async function main(): Promise<void> {
  const [email, password, name = 'Platform Admin'] = process.argv.slice(2);
  if (!email || !password || password.length < 10) {
    console.error('Usage: create-admin <email> <password (10+ chars)> [name]');
    process.exit(1);
  }
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  try {
    const admin = await app.get(AdminAuthService).create(email, password, name);
    console.log(`Created platform admin ${admin.email} (${admin.id})`);
  } finally {
    await app.close();
  }
}

void main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
