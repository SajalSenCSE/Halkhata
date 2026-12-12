import { Test } from '@nestjs/testing';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Connection, Model } from 'mongoose';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { hashPassword } from '../src/common/crypto';
import { configureApp } from '../src/main';
import { User } from '../src/modules/users/user.schema';

export interface Harness {
  app: NestExpressApplication;
  connection: Connection;
  close(): Promise<void>;
}

export async function startApp(): Promise<Harness> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
  configureApp(app, []);
  await app.init();
  const connection = app.get<Connection>(getConnectionToken());
  await connection.dropDatabase();
  // Create indexes up front: unique indexes are part of what the tests verify.
  await Promise.all(Object.values(connection.models).map((m) => m.createIndexes()));
  return { app, connection, close: () => app.close() };
}

let phoneCounter = 10_000_000;

/** A logged-in shop owner with a shop. Users are inserted directly to skip the OTP step. */
export async function createOwnerWithShop(h: Harness, name = 'Owner') {
  const users = h.app.get<Model<User>>(getModelToken(User.name));
  const phone = `+8801${7}${String(phoneCounter++).padStart(8, '0')}`;
  await users.create({
    phone,
    phoneVerifiedAt: new Date(),
    name,
    passwordHash: await hashPassword('secret-pass-1'),
    kyc: { status: 'pending', docType: 'nid', numberLast4: '7890', numberEnc: 'x' },
  });
  const login = await request(h.app.getHttpServer())
    .post('/v1/auth/login')
    .send({ identifier: phone, password: 'secret-pass-1' })
    .expect(200);
  const token = login.body.accessToken as string;
  const shop = await request(h.app.getHttpServer())
    .post('/v1/shops')
    .set('Authorization', `Bearer ${token}`)
    .send({ name: `${name} Store`, address: { line: '1 Bazar Road', district: 'Dhaka' } })
    .expect(201);
  return new ShopClient(h, token, shop.body.id as string);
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
