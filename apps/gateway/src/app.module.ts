import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  CoreAuthModule,
  CoreConfigModule,
  createDatabaseModule,
  createLoggerModule,
  FieldCipherProvider,
  MessagingModule,
  OutboxEvent,
  OutboxEventSchema,
} from '@halkhata/server-core';
import { loadGatewayEnv } from './config/env';
import { RedisModule } from './redis/redis.module';
import { AdminAuthController } from './modules/admin-auth/controllers/admin-auth.controller';
import { PlatformAdminRepository } from './modules/admin-auth/repositories/platform-admin.repository';
import { PlatformAdmin, PlatformAdminSchema } from './modules/admin-auth/schemas/platform-admin.schema';
import { AdminAuthService } from './modules/admin-auth/services/admin-auth.service';
import { AuthController } from './modules/auth/controllers/auth.controller';
import { SessionRepository } from './modules/auth/repositories/session.repository';
import { Session, SessionSchema } from './modules/auth/schemas/session.schema';
import { AuthService } from './modules/auth/services/auth.service';
import { OtpService } from './modules/auth/services/otp.service';
import { TokenService } from './modules/auth/services/token.service';
import { GatewayOutboxRelay, OutboxRepository } from './modules/events/gateway-outbox';
import { HealthController } from './modules/health/health.controller';
import { InternalUsersController } from './modules/internal/internal-users.controller';
import { MeController } from './modules/users/controllers/me.controller';
import { UserRepository } from './modules/users/repositories/user.repository';
import { User, UserSchema } from './modules/users/schemas/user.schema';
import { UsersService } from './modules/users/services/users.service';

const env = loadGatewayEnv();

/**
 * Gateway service (:3000). Owns identity: users, sessions, OTP, KYC and platform-admin
 * logins. Issues the JWTs every other service verifies, and forwards all other public
 * routes to the owning service (see modules/proxy).
 */
@Module({
  imports: [
    CoreConfigModule.forRoot(() => env),
    createLoggerModule('gateway', env.NODE_ENV),
    createDatabaseModule((e) => e.MONGO_URI as string),
    MongooseModule.forFeature([
      { name: User.name, schema: UserSchema },
      { name: Session.name, schema: SessionSchema },
      { name: PlatformAdmin.name, schema: PlatformAdminSchema },
      { name: OutboxEvent.name, schema: OutboxEventSchema },
    ]),
    RedisModule,
    MessagingModule.forRoot({ service: 'gateway' }),
    CoreAuthModule.forRoot(),
  ],
  controllers: [AuthController, AdminAuthController, MeController, InternalUsersController, HealthController],
  providers: [
    FieldCipherProvider,
    UserRepository,
    SessionRepository,
    PlatformAdminRepository,
    OutboxRepository,
    GatewayOutboxRelay,
    OtpService,
    TokenService,
    AuthService,
    AdminAuthService,
    UsersService,
  ],
})
export class AppModule {}
