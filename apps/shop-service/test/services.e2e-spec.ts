import { Types } from 'mongoose';
import request from 'supertest';
import { USER_REGISTERED, type EventEnvelope, type UserRegisteredData } from '@halkhata/shared';
import { UserRegisteredConsumer } from '../src/modules/events/user-registered.consumer';
import { addUser, createOwnerWithShop, Harness, internal, ShopClient, startApp, taka } from './harness';

/**
 * shop-service's contracts with the other services: the JWT from the gateway,
 * the KYC check, the user.registered event, and the internal API used by
 * customer-service and admin-service.
 */
describe('shop-service ↔ other services (e2e)', () => {
  let h: Harness;
  let shop: ShopClient;

  beforeAll(async () => {
    h = await startApp();
    shop = await createOwnerWithShop(h, 'Karim');
  });
  afterAll(async () => h.close());

  describe('authentication and KYC', () => {
    it('rejects requests without a token, with a bad token, or with an admin token', async () => {
      const server = h.app.getHttpServer();
      await request(server).get('/v1/shops').expect(401);
      await request(server).get('/v1/shops').set('Authorization', 'Bearer not-a-jwt').expect(401);
      const admin = h.tokenFor(new Types.ObjectId().toString(), 'admin');
      await request(server).get('/v1/shops').set('Authorization', `Bearer ${admin}`).expect(403);
    });

    it('a user without submitted KYC cannot create a shop (checked with the gateway)', async () => {
      const user = addUser(h, 'NoKyc', 'none');
      const res = await request(h.app.getHttpServer())
        .post('/v1/shops')
        .set('Authorization', `Bearer ${user.token}`)
        .send({ name: 'No KYC Store', address: { line: 'Road 2', district: 'Khulna' } })
        .expect(422);
      expect(res.body.code).toBe('KYC_REQUIRED');
    });

    it('the internal API needs the service token', async () => {
      await request(h.app.getHttpServer()).get('/internal/shops').expect(401);
      await request(h.app.getHttpServer()).get('/internal/shops').set('x-service-token', 'wrong').expect(401);
      await internal(h, '/internal/shops').expect(200);
    });
  });

  describe('a customer registers and sees their dues', () => {
    const phone = '+8801912345678';
    const userId = new Types.ObjectId().toString();
    let accountId: string;

    it('links every shop customer with the verified phone when gateway.user.registered arrives', async () => {
      const other = await createOwnerWithShop(h, 'Jamal');
      const atKarim = await shop.addCustomer({ displayName: 'Nadia', phone, openingBalance: taka(300) });
      await other.addCustomer({ displayName: 'Nadia apa', phone });
      accountId = atKarim.id;

      const event: EventEnvelope<UserRegisteredData> = {
        id: new Types.ObjectId().toString(),
        type: USER_REGISTERED,
        source: 'gateway',
        occurredAt: new Date().toISOString(),
        data: { userId, verifiedPhone: phone, verifiedEmail: null },
      };
      const consumer = h.app.get(UserRegisteredConsumer);
      expect(await consumer.handle(event)).toBe(2);
      expect(await consumer.handle(event)).toBe(0); // re-delivery is harmless

      const linked = await shop.get(`/customers/${accountId}`).expect(200);
      expect(linked.body.hasAccount).toBe(true);
    });

    it('customer-service can list the accounts with balances', async () => {
      const res = await internal(h, `/internal/customer-accounts?userId=${userId}`).expect(200);
      expect(res.body.data).toHaveLength(2);
      const karim = res.body.data.find((a: { id: string }) => a.id === accountId);
      expect(karim.balance).toBe(taka(300));
      expect(karim.shop.name).toBe('Karim Store');
    });

    it('…and read invoices and the ledger of their own account only', async () => {
      const invoices = await internal(h, `/internal/customer-accounts/${accountId}/invoices?userId=${userId}`).expect(200);
      expect(invoices.body.data).toHaveLength(1);
      expect(invoices.body.data[0].number).toMatch(/^OB-/);

      const detail = await internal(
        h,
        `/internal/customer-accounts/${accountId}/invoices/${invoices.body.data[0].id}?userId=${userId}`,
      ).expect(200);
      expect(detail.body.revisions).toEqual([]);

      const ledger = await internal(h, `/internal/customer-accounts/${accountId}/ledger?userId=${userId}`).expect(200);
      expect(ledger.body.customer.balance).toBe(taka(300));

      const stranger = new Types.ObjectId().toString();
      await internal(h, `/internal/customer-accounts/${accountId}/invoices?userId=${stranger}`).expect(404);
    });

    it('changing the customer phone unlinks the account (it must be claimed again)', async () => {
      await shop.patch(`/customers/${accountId}`, { phone: '01912000000' }).expect(200);
      const res = await internal(h, `/internal/customer-accounts?userId=${userId}`).expect(200);
      expect(res.body.data).toHaveLength(1);
    });
  });

  describe('platform admin (via admin-service)', () => {
    it('lists shops, verifies one and suspends it', async () => {
      const list = await internal(h, '/internal/shops?status=trial').expect(200);
      expect(list.body.data.length).toBeGreaterThanOrEqual(2);

      const server = h.app.getHttpServer();
      const verified = await request(server)
        .post(`/internal/shops/${shop.shopId}/verification`)
        .set('x-service-token', h.serviceToken)
        .send({ decision: 'verified' })
        .expect(201);
      expect(verified.body.verification.status).toBe('verified');

      const suspended = await request(server)
        .post(`/internal/shops/${shop.shopId}/status`)
        .set('x-service-token', h.serviceToken)
        .send({ status: 'suspended' })
        .expect(201);
      expect(suspended.body.status).toBe('suspended');

      const stats = await internal(h, '/internal/shops/stats').expect(200);
      expect(stats.body.shops.byStatus.suspended).toBe(1);
    });
  });
});
