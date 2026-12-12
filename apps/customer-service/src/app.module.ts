import { Module } from '@nestjs/common';
import { CoreAuthModule, CoreConfigModule, createDatabaseModule, createLoggerModule } from '@halkhata/server-core';
import { ShopServiceClient } from './clients/shop-service.client';
import { loadCustomerEnv } from './config/env';
import { MyAccountsController } from './modules/accounts/controllers/my-accounts.controller';
import { MyAccountsService } from './modules/accounts/services/my-accounts.service';
import { HealthController } from './modules/health/health.controller';

const env = loadCustomerEnv();

/**
 * customer-service (:3002): the customer app's API (/v1/me/accounts…).
 * Reads dues from shop-service's internal API. Its own database will hold
 * disputes and the notification inbox when those arrive (Phase 3).
 */
@Module({
  imports: [
    CoreConfigModule.forRoot(() => env),
    createLoggerModule('customer-service', env.NODE_ENV),
    createDatabaseModule((e) => e.MONGO_URI as string),
    CoreAuthModule.forRoot(),
  ],
  controllers: [MyAccountsController, HealthController],
  providers: [ShopServiceClient, MyAccountsService],
})
export class AppModule {}
