import { Test } from '@nestjs/testing';
import { getConnectionToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { JwtService } from '@nestjs/jwt';
import { Connection, Types } from 'mongoose';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { configureApp, ENV, SERVICE_TOKEN_HEADER, type AccessTokenPayload } from '@halkhata/server-core';
import { AppModule } from '../src/app.module';
import { GatewayClient, type GatewayUser } from '../src/clients/gateway.client';
import type { ShopEnv } from '../src/config/env';

/**
 * Runs shop-service on its own: users live in the gateway, so tests sign the gateway's
 * JWT themselves and replace the gateway client with an in-memory stub.
 */
export class FakeGateway {
  readonly users = new Map<string, GatewayUser>();

  getUser(userId: string): Promise<GatewayUser> {
    const user = this.users.get(userId);
    if (!user) return Promise.reject(new Error(`unknown user ${userId}`));
    return Promise.resolve(user);
  }
}

export interface Harness {
  app: NestExpressApplication;
  connection: Connection;
  gateway: FakeGateway;
  serviceToken: string;
  /** A signed access token, as the gateway would issue it. */
  tokenFor(userId: string, typ?: AccessTokenPayload['typ']): string;
  close(): Promise<void>;
}

export async function startApp(): Promise<Harness> {
  const gateway = new FakeGateway();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(GatewayClient)
    .useValue(gateway)
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
  configureApp(app);
  await app.init();
  const connection = app.get<Connection>(getConnectionToken());
  await connection.dropDatabase();
  // Create indexes up front: unique indexes are part of what the tests verify.
  await Promise.all(Object.values(connection.models).map((m) => m.createIndexes()));
  const jwt = app.get(JwtService);
  return {
    app,
    connection,
    gateway,
    serviceToken: app.get<ShopEnv>(ENV).INTERNAL_SERVICE_TOKEN,
    tokenFor: (userId, typ = 'user') => jwt.sign({ sub: userId, typ, sid: randomUUID() } satisfies AccessTokenPayload),
    close: () => app.close(),
  };
}

let phoneCounter = 10_000_000;

/** A gateway user with submitted KYC (so they may own a shop). */
export function addUser(h: Harness, name = 'Owner', kyc: GatewayUser['kyc']['status'] = 'pending') {
  const id = new Types.ObjectId().toString();
  const phone = `+8801${7}${String(phoneCounter++).padStart(8, '0')}`;
  h.gateway.users.set(id, { id, name, phone, email: null, status: 'active', kyc: { status: kyc } });
  return { id, phone, token: h.tokenFor(id) };
}

/** A logged-in shop owner with a shop. */
export async function createOwnerWithShop(h: Harness, name = 'Owner') {
  const user = addUser(h, name);
  const shop = await request(h.app.getHttpServer())
    .post('/v1/shops')
    .set('Authorization', `Bearer ${user.token}`)
    .send({ name: `${name} Store`, address: { line: '1 Bazar Road', district: 'Dhaka' } })
    .expect(201);
  return new ShopClient(h, user.token, shop.body.id as string);
}

/** Calls shop-service's /internal API the way another service would. */
export function internal(h: Harness, path: string) {
  return request(h.app.getHttpServer()).get(path).set(SERVICE_TOKEN_HEADER, h.serviceToken);
}

/** Small helper so tests read like the shop owner's actions. */
export class ShopClient {
  constructor(
    private readonly h: Harness,
    readonly token: string,
    readonly shopId: string,
  ) {}

  private req(method: 'get' | 'post' | 'put' | 'patch' | 'delete', path: string, key?: string) {
    const r = request(this.h.app.getHttpServer())
      [method](`/v1/shops/${this.shopId}${path}`)
      .set('Authorization', `Bearer ${this.token}`);
    return key ? r.set('Idempotency-Key', key) : r;
  }

  get(path: string) {
    return this.req('get', path);
  }
  post(path: string, body: object, key: string | null = randomUUID()) {
    return this.req('post', path, key ?? undefined).send(body);
  }
  put(path: string, body: object) {
    return this.req('put', path).send(body);
  }
  patch(path: string, body: object) {
    return this.req('patch', path).send(body);
  }

  async addCustomer(body: object) {
    const res = await this.post('/customers', body).expect(201);
    return res.body as { id: string; balance: number };
  }
  async reconcile(customerId: string) {
    const res = await this.get(`/customers/${customerId}/reconcile`).expect(200);
    return res.body as { ok: boolean; issues: string[]; balance: number };
  }
}

export const taka = (bdt: number) => Math.round(bdt * 100);
