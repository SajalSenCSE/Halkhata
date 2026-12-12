import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CoreAuthModule, CoreConfigModule, createDatabaseModule, createLoggerModule } from '@halkhata/server-core';
import { GatewayClient } from './clients/gateway.client';
import { ShopServiceClient } from './clients/shop-service.client';
import { loadAdminEnv } from './config/env';
import { AdminAuditLogRepository } from './modules/audit/repositories/admin-audit-log.repository';
import { AdminAuditLog, AdminAuditLogSchema } from './modules/audit/schemas/admin-audit-log.schema';
import { AuditService } from './modules/audit/services/audit.service';
import { HealthController } from './modules/health/health.controller';
import { KycController } from './modules/kyc/controllers/kyc.controller';
import { KycReviewService } from './modules/kyc/services/kyc-review.service';
import { AdminController } from './modules/shops/controllers/shops.controller';
import { ShopAdminService } from './modules/shops/services/shop-admin.service';

const env = loadAdminEnv();

/**
 * admin-service (:3003): the platform admin API (/v1/admin/*, except login which is in
 * the gateway). Accepts only admin tokens. Changes users via the gateway and shops via
 * shop-service, and keeps its own audit log of every admin action.
 */
@Module({
  imports: [
    CoreConfigModule.forRoot(() => env),
    createLoggerModule('admin-service', env.NODE_ENV),
    createDatabaseModule((e) => e.MONGO_URI as string),
    MongooseModule.forFeature([{ name: AdminAuditLog.name, schema: AdminAuditLogSchema }]),
    CoreAuthModule.forRoot(),
  ],
  controllers: [KycController, AdminController, HealthController],
  providers: [GatewayClient, ShopServiceClient, AdminAuditLogRepository, AuditService, KycReviewService, ShopAdminService],
})
export class AppModule {}
