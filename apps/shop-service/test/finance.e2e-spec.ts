import { getModelToken } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { randomUUID } from 'node:crypto';
import { LedgerEntry } from '../src/modules/finance/schemas/ledger-entry.schema';
import { createOwnerWithShop, Harness, ShopClient, startApp, taka } from './harness';

/**
 * End-to-end money flows against a real MongoDB replica set (transactions included).
 * After every scenario the customer's books are reconciled:
 *   balance = Σ ledger = last balanceAfter = Σ open due − advance, gapless seq.
 */
describe('Shop core: customers, invoices, ledger, payments (e2e)', () => {
  let h: Harness;
  let shop: ShopClient;

  beforeAll(async () => {
    h = await startApp();
    shop = await createOwnerWithShop(h, 'Rahim');
  });
  afterAll(async () => h.close());

  function sale(customerId: string, items: object[], extra: object = {}) {
    return shop.post('/invoices', { customerId, items, ...extra });
  }

  async function expectBooksBalanced(customerId: string, balance: number) {
    const report = await shop.reconcile(customerId);
    expect(report.issues).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.balance).toBe(balance);
  }

  describe('Sohag’s scenario from the requirements', () => {
    let sohag: string;
    let invoiceId: string;
    let openingId: string;

    it('adds Sohag with a 1,000 BDT opening balance from the paper book', async () => {
      const c = await shop.addCustomer({
        displayName: 'Sohag',
        phone: '01811111111',
        openingBalance: taka(1000),
        openingBalanceDate: '2026-11-01T00:00:00Z',
      });
      sohag = c.id;
      expect(c.balance).toBe(taka(1000));
      const opening = await shop.get(`/invoices?customerId=${sohag}&kind=opening`).expect(200);
      openingId = opening.body.data[0].id;
      expect(opening.body.data[0].number).toMatch(/^OB-/);
    });

    it('sells rice 5 kg, master oil 1 L and soap 1 piece: total 760, due 1,760', async () => {
      const res = await sale(sohag, [
        { name: 'Rice', unit: 'kg', qty: '5', unitPrice: taka(100) },
        { name: 'Master Oil', unit: 'litre', qty: 1, unitPrice: taka(210) },
        { name: 'Soap', unit: 'piece', qty: '1', unitPrice: taka(50) },
      ]).expect(201);
      invoiceId = res.body.invoice.id;
      expect(res.body.invoice.total).toBe(taka(760));
      expect(res.body.invoice.items.map((i: { lineTotal: number }) => i.lineTotal)).toEqual([
        taka(500),
        taka(210),
        taka(50),
      ]);
      expect(res.body.invoice.number).toMatch(/^INV-/);
      expect(res.body.customer.balance).toBe(taka(1760));
      await expectBooksBalanced(sohag, taka(1760));
    });

    it('Sohag pays 500: it goes to the OLDEST due first (the opening balance)', async () => {
      const res = await shop.post('/payments', { customerId: sohag, amount: taka(500) }).expect(201);
      expect(res.body.payment.receiptNo).toMatch(/^RCP-/);
      expect(res.body.payment.allocations).toEqual([
        expect.objectContaining({ invoiceId: openingId, amount: taka(500) }),
      ]);
      expect(res.body.customer.balance).toBe(taka(1260));

      const ob = await shop.get(`/invoices/${openingId}`).expect(200);
      expect(ob.body).toMatchObject({ paymentStatus: 'partial', paidAmount: taka(500), dueAmount: taka(500) });
      const inv = await shop.get(`/invoices/${invoiceId}`).expect(200);
      expect(inv.body).toMatchObject({ paymentStatus: 'unpaid', dueAmount: taka(760) });
      await expectBooksBalanced(sohag, taka(1260));
    });

    it('the owner edits the invoice 760 → 710: revision saved, only −50 posted', async () => {
      const res = await shop
        .put(`/invoices/${invoiceId}`, {
          expectedRevision: 1,
          editReason: 'Oil price was 160',
          items: [
            { name: 'Rice', unit: 'kg', qty: '5', unitPrice: taka(100) },
            { name: 'Master Oil', unit: 'litre', qty: '1', unitPrice: taka(160) },
            { name: 'Soap', unit: 'piece', qty: '1', unitPrice: taka(50) },
          ],
        })
        .expect(200);
      expect(res.body.invoice).toMatchObject({ total: taka(710), revision: 2 });
      expect(res.body.customer.balance).toBe(taka(1210));

      const revs = await shop.get(`/invoices/${invoiceId}/revisions`).expect(200);
      expect(revs.body.data).toEqual([expect.objectContaining({ revision: 1, total: taka(760) })]);

      const ledger = await shop.get(`/customers/${sohag}/ledger`).expect(200);
      expect(ledger.body.data[0]).toMatchObject({ type: 'INVOICE_EDIT', amount: -taka(50), balanceAfter: taka(1210) });
      await expectBooksBalanced(sohag, taka(1210));
    });

    it('a stale edit (old revision number) is rejected', async () => {
      const res = await shop
        .put(`/invoices/${invoiceId}`, { expectedRevision: 1, items: [{ name: 'X', unit: 'kg', qty: '1', unitPrice: 100 }] })
        .expect(409);
      expect(res.body.code).toBe('INVOICE_CHANGED');
    });

    it('the statement lists every entry newest first with running balance', async () => {
      const ledger = await shop.get(`/customers/${sohag}/ledger`).expect(200);
      expect(ledger.body.data.map((e: { type: string }) => e.type)).toEqual([
        'INVOICE_EDIT',
        'PAYMENT',
        'INVOICE',
        'OPENING_BALANCE',
      ]);
      expect(ledger.body.data.map((e: { seq: number }) => e.seq)).toEqual([4, 3, 2, 1]);
    });
  });

  describe('advance credit, edits below paid, voids', () => {
    let karim: string;

    beforeAll(async () => {
      karim = (await shop.addCustomer({ displayName: 'Karim', phone: '01822222222' })).id;
    });

    it('overpayment becomes advance credit, used by the next invoice', async () => {
      const pay = await shop.post('/payments', { customerId: karim, amount: taka(300) }).expect(201);
      expect(pay.body.payment.unallocated).toBe(taka(300));
      expect(pay.body.customer.balance).toBe(-taka(300));

      const inv = await sale(karim, [{ name: 'Sugar', unit: 'kg', qty: '2', unitPrice: taka(120) }]).expect(201);
      expect(inv.body.invoice).toMatchObject({ total: taka(240), paidAmount: taka(240), paymentStatus: 'paid' });
      expect(inv.body.customer.balance).toBe(-taka(60));
      await expectBooksBalanced(karim, -taka(60));
    });

    it('editing a paid invoice below what was paid turns the excess into credit for other dues', async () => {
      const a = await sale(karim, [{ name: 'Flour', unit: 'kg', qty: '1', unitPrice: taka(100) }]).expect(201);
      // 60 advance already applied to A: due 40.
      expect(a.body.invoice.dueAmount).toBe(taka(40));
      const b = await sale(karim, [{ name: 'Lentils', unit: 'kg', qty: '1', unitPrice: taka(150) }]).expect(201);
      await shop.post('/payments', { customerId: karim, amount: taka(40) }).expect(201); // A fully paid

      const edited = await shop
        .put(`/invoices/${a.body.invoice.id}`, {
          expectedRevision: 1,
          items: [{ name: 'Flour', unit: 'kg', qty: '0.5', unitPrice: taka(100) }],
        })
        .expect(200);
      expect(edited.body.invoice).toMatchObject({ total: taka(50), paidAmount: taka(50), paymentStatus: 'paid' });
      const bAfter = await shop.get(`/invoices/${b.body.invoice.id}`).expect(200);
      expect(bAfter.body).toMatchObject({ paidAmount: taka(50), dueAmount: taka(100), paymentStatus: 'partial' });
      await expectBooksBalanced(karim, taka(100));
    });

    it('voiding an invoice reverses it and re-allocates what was paid on it', async () => {
      const before = (await shop.get(`/customers/${karim}`).expect(200)).body.balance as number;
      const c = await sale(karim, [{ name: 'Tea', unit: 'packet', qty: '1', unitPrice: taka(80) }]).expect(201);
      const voided = await shop.post(`/invoices/${c.body.invoice.id}/void`, { reason: 'Entered twice' }, null).expect(201);
      expect(voided.body.invoice.status).toBe('void');
      expect(voided.body.customer.balance).toBe(before);
      await shop.post(`/invoices/${c.body.invoice.id}/void`, { reason: 'again' }, null).expect(422);
      await expectBooksBalanced(karim, before);
    });

    it('voiding a payment re-opens the most recently paid dues', async () => {
      const before = (await shop.get(`/customers/${karim}`).expect(200)).body.balance as number;
      const pay = await shop.post('/payments', { customerId: karim, amount: taka(100) }).expect(201);
      expect(pay.body.customer.balance).toBe(before - taka(100));
      const v = await shop.post(`/payments/${pay.body.payment.id}/void`, { reason: 'Wrong customer' }, null).expect(201);
      expect(v.body.payment.status).toBe('void');
      expect(v.body.customer.balance).toBe(before);
      await expectBooksBalanced(karim, before);
    });

    it('a manual credit adjustment pays down dues like a payment', async () => {
      const before = (await shop.get(`/customers/${karim}`).expect(200)).body.balance as number;
      const res = await shop
        .post(`/customers/${karim}/adjustments`, { direction: 'credit', amount: taka(10), reason: 'Dispute settled' })
        .expect(201);
      expect(res.body.customer.balance).toBe(before - taka(10));
      await expectBooksBalanced(karim, before - taka(10));
    });
  });

  describe('idempotency (double taps on a slow network)', () => {
    it('the same Idempotency-Key twice creates ONE invoice and returns the same response', async () => {
      const c = await shop.addCustomer({ displayName: 'Rina', phone: '01833333333' });
      const key = randomUUID();
      const body = { customerId: c.id, items: [{ name: 'Egg', unit: 'dozen', qty: '1', unitPrice: taka(150) }] };
      const first = await shop.post('/invoices', body, key).expect(201);
      const second = await shop.post('/invoices', body, key).expect(201);
      expect(second.body.invoice.id).toBe(first.body.invoice.id);
      const list = await shop.get(`/invoices?customerId=${c.id}`).expect(200);
      expect(list.body.data).toHaveLength(1);
      await expectBooksBalanced(c.id, taka(150));
    });

    it('re-using a key for a different request is rejected', async () => {
      const c = await shop.addCustomer({ displayName: 'Mina', phone: '01844444444' });
      const key = randomUUID();
      await shop.post('/payments', { customerId: c.id, amount: 100 }, key).expect(201);
      const res = await shop.post('/payments', { customerId: c.id, amount: 200 }, key).expect(422);
      expect(res.body.code).toBe('IDEMPOTENCY_KEY_REUSED');
    });

    it('money requests without a key are refused', async () => {
      const c = await shop.addCustomer({ displayName: 'Nila', phone: '01855555555' });
      const res = await shop.post('/payments', { customerId: c.id, amount: 100 }, null).expect(400);
      expect(res.body.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
    });

    it('parallel requests with the SAME key still create only one payment', async () => {
      const c = await shop.addCustomer({ displayName: 'Ruma', phone: '01866666666' });
      const key = randomUUID();
      const results = await Promise.all(
        Array.from({ length: 5 }, () => shop.post('/payments', { customerId: c.id, amount: taka(10) }, key)),
      );
      const ok = results.filter((r) => r.status === 201);
      expect(ok.length).toBeGreaterThanOrEqual(1);
      expect(new Set(ok.map((r) => r.body.payment.id)).size).toBe(1);
      await expectBooksBalanced(c.id, -taka(10));
    });
  });

  describe('concurrency', () => {
    it('20 simultaneous payments and invoices on one customer: no lost updates, gapless ledger', async () => {
      const c = await shop.addCustomer({ displayName: 'Busy', phone: '01877777777', openingBalance: taka(5000) });
      const ops = Array.from({ length: 20 }, (_, i) =>
        i % 2 === 0
          ? shop.post('/payments', { customerId: c.id, amount: taka(100) })
          : sale(c.id, [{ name: 'Item', unit: 'piece', qty: '1', unitPrice: taka(30) }]),
      );
      const results = await Promise.all(ops);
      expect(results.map((r) => r.status)).toEqual(Array(20).fill(201));
      // 5000 − 10×100 + 10×30 = 4300
      await expectBooksBalanced(c.id, taka(4300));
      const statement = await shop.get(`/customers/${c.id}/ledger?limit=100`).expect(200);
      expect(statement.body.data).toHaveLength(21);
    });
  });

  describe('credit limits', () => {
    it("'warn' policy: going over needs confirmation; 'block' policy refuses", async () => {
      await shop.patch('', { settings: { defaultCreditLimit: taka(2000), creditPolicy: 'warn' } }).expect(200);
      const c = await shop.addCustomer({ displayName: 'Limit', phone: '01888888888', openingBalance: taka(1800) });
      const items = [{ name: 'Rice', unit: 'kg', qty: '5', unitPrice: taka(100) }];

      const needConfirm = await sale(c.id, items).expect(409);
      expect(needConfirm.body.code).toBe('CREDIT_LIMIT_CONFIRM_REQUIRED');
      expect(needConfirm.body.details).toMatchObject({ limit: taka(2000), newBalance: taka(2300) });

      const confirmed = await sale(c.id, items, { confirmOverLimit: true }).expect(201);
      expect(confirmed.body.warnings).toEqual(['CREDIT_LIMIT_EXCEEDED']);

      await shop.patch('', { settings: { creditPolicy: 'block' } }).expect(200);
      const blocked = await sale(c.id, items, { confirmOverLimit: true }).expect(422);
      expect(blocked.body.code).toBe('CREDIT_LIMIT_EXCEEDED');

      // A per-customer limit overrides the shop default (0 = no limit).
      await shop.patch(`/customers/${c.id}`, { creditLimit: 0 }).expect(200);
      await sale(c.id, items).expect(201);
      await shop.patch('', { settings: { defaultCreditLimit: 0, creditPolicy: 'warn' } }).expect(200);
      await expectBooksBalanced(c.id, taka(2800));
    });
  });

  describe('customers, products and search', () => {
    it('rejects a duplicate phone in the same shop, with the existing customer id', async () => {
      const first = await shop.addCustomer({ displayName: 'Dup', phone: '01899999999' });
      const res = await shop.post('/customers', { displayName: 'Dup 2', phone: '+8801899999999' }).expect(409);
      expect(res.body.code).toBe('CUSTOMER_EXISTS');
      expect(res.body.details.customerId).toBe(first.id);
    });

    it('searches customers by name prefix and by phone digits', async () => {
      const byName = await shop.get('/customers?q=soh').expect(200);
      expect(byName.body.data.map((c: { displayName: string }) => c.displayName)).toContain('Sohag');
      const byPhone = await shop.get('/customers?q=01811').expect(200);
      expect(byPhone.body.data[0].displayName).toBe('Sohag');
      const debtors = await shop.get('/customers?sort=balance&hasDue=true&limit=2').expect(200);
      expect(debtors.body.data).toHaveLength(2);
      expect(debtors.body.page.nextCursor).toEqual(expect.any(String));
      const next = await shop.get(`/customers?sort=balance&hasDue=true&limit=2&cursor=${debtors.body.page.nextCursor}`).expect(200);
      expect(debtors.body.data[1].balance).toBeGreaterThanOrEqual(next.body.data[0].balance);
    });

    it('invoices from the catalog snapshot the price: later price changes don’t touch old invoices', async () => {
      const product = await shop.post('/products', { name: 'Miniket Rice', unit: 'kg', price: taka(75) }, null).expect(201);
      const c = await shop.addCustomer({ displayName: 'Snapshot', phone: '01712121212' });
      const inv = await sale(c.id, [{ productId: product.body.id, qty: '2' }]).expect(201);
      expect(inv.body.invoice.items[0]).toMatchObject({ name: 'Miniket Rice', unitPrice: taka(75), lineTotal: taka(150) });

      await shop.patch(`/products/${product.body.id}`, { price: taka(80), name: 'Miniket Rice (new)' }).expect(200);
      const again = await shop.get(`/invoices/${inv.body.invoice.id}`).expect(200);
      expect(again.body.items[0]).toMatchObject({ name: 'Miniket Rice', unitPrice: taka(75) });
      const p = await shop.get(`/products/${product.body.id}`).expect(200);
      expect(p.body.priceHistory.map((x: { price: number }) => x.price)).toEqual([taka(75), taka(80)]);
    });

    it('the dashboard shows today’s sales, collections and outstanding dues', async () => {
      const res = await shop.get('/reports/dashboard').expect(200);
      expect(res.body.today.sales).toBeGreaterThan(0);
      expect(res.body.today.collected).toBeGreaterThan(0);
      expect(res.body.outstanding.amount).toBeGreaterThan(0);
      expect(res.body.topDebtors.length).toBeGreaterThan(0);
    });
  });

  describe('tenant isolation', () => {
    it("another shop owner can't see or charge this shop's customers", async () => {
      const other = await createOwnerWithShop(h, 'Other');
      const victim = await shop.addCustomer({ displayName: 'Private', phone: '01713131313' });

      // Using the other shop's own route with our customer id: not found.
      await other.get(`/customers/${victim.id}`).expect(404);
      await other
        .post('/invoices', { customerId: victim.id, items: [{ name: 'X', unit: 'kg', qty: '1', unitPrice: 100 }] })
        .expect(404);
      await other.post('/payments', { customerId: victim.id, amount: 100 }).expect(404);

      // Calling our shop's route with their token: the shop itself is "not found".
      const sneaky = new ShopClient(h, other.token, shop.shopId);
      await sneaky.get('/customers').expect(404);
      await expectBooksBalanced(victim.id, 0);
    });
  });

  describe('ledger immutability', () => {
    it('updating or deleting a ledger entry is impossible through the model', async () => {
      const entries = h.app.get<Model<LedgerEntry>>(getModelToken(LedgerEntry.name));
      const shopId = new Types.ObjectId(shop.shopId);
      await expect(entries.updateOne({ shopId }, { $set: { amount: 1 } }).exec()).rejects.toThrow(/append-only/);
      await expect(entries.deleteMany({ shopId }).exec()).rejects.toThrow(/append-only/);
    });
  });
});
