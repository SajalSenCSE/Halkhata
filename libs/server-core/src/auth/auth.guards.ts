import {
  CanActivate,
  DynamicModule,
  ExecutionContext,
  Global,
  Inject,
  Injectable,
  Module,
  SetMetadata,
} from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { BaseEnv, ENV } from '../config/env';
import { ForbiddenError, UnauthorizedError } from '../http/errors';
import { requestContext } from '../http/request-context';

/** Claims in the access token issued by the gateway. */
export interface AccessTokenPayload {
  sub: string;
  typ: 'user' | 'admin';
  sid: string;
}

const IS_PUBLIC = 'isPublic';
const ACTOR_TYPES = 'actorTypes';

/** Reachable without an access token (login, health, /internal routes with their own guard). */
export const Public = () => SetMetadata(IS_PUBLIC, true);
/** Restricts a route to an actor type. Default is 'user'; admin routes use @Actors('admin'). */
export const Actors = (...types: AccessTokenPayload['typ'][]) => SetMetadata(ACTOR_TYPES, types);

/**
 * Global guard in every service: secure by default. Verifies the gateway-issued JWT
 * locally (no network call), so each service protects itself even if reached directly.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = context.switchToHttp().getRequest<Request>();
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw new UnauthorizedError();

    let payload: AccessTokenPayload;
    try {
      payload = await this.jwt.verifyAsync<AccessTokenPayload>(header.slice(7));
    } catch {
      throw new UnauthorizedError('TOKEN_INVALID', 'Your session has expired');
    }
    const allowed = this.reflector.getAllAndOverride<AccessTokenPayload['typ'][]>(ACTOR_TYPES, targets) ?? ['user'];
    if (!allowed.includes(payload.typ)) throw new ForbiddenError();

    requestContext.set({ userId: payload.sub, actorType: payload.typ });
    return true;
  }
}

export const SERVICE_TOKEN_HEADER = 'x-service-token';

/** Protects /internal/* routes: only other Halkhata services (holding the shared token) may call them. */
@Injectable()
export class InternalServiceGuard implements CanActivate {
  private readonly expected: Buffer;

  constructor(@Inject(ENV) env: BaseEnv) {
    this.expected = Buffer.from(env.INTERNAL_SERVICE_TOKEN);
  }

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const given = Buffer.from(String(req.headers[SERVICE_TOKEN_HEADER] ?? ''));
    if (given.length !== this.expected.length || !timingSafeEqual(given, this.expected)) {
      throw new UnauthorizedError('SERVICE_TOKEN_INVALID', 'Internal endpoint');
    }
    return true;
  }
}

/** Registers JWT verification and the global JwtAuthGuard. Import once in each service's AppModule. */
@Global()
@Module({})
export class CoreAuthModule {
  static forRoot(): DynamicModule {
    return {
      module: CoreAuthModule,
      imports: [
        JwtModule.registerAsync({
          inject: [ENV],
          useFactory: (env: BaseEnv) => ({
            secret: env.JWT_ACCESS_SECRET,
            verifyOptions: { algorithms: ['HS256'] },
          }),
        }),
      ],
      providers: [{ provide: APP_GUARD, useClass: JwtAuthGuard }, InternalServiceGuard],
      exports: [JwtModule, InternalServiceGuard],
    };
  }
}
