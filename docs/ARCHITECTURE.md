# Halkhata — Multi-Tenant Shop Due Management & Digital Ledger SaaS
## Architecture Proposal (v0.2 — updated with the owner's answers; see "Confirmed decisions")

---

## 0. Context

Shop owners in Bangladesh keep customer dues (*baki*) in paper *halkhata* books. These records are easy to lose, hard to total, and can't be checked by the customer. Halkhata is a SaaS product with three apps:
- **Platform Admin**: the SaaS owner manages shops, subscriptions and usage billing.
- **Shop app**: the shop owner or staff record sales on credit (invoices), payments and products, and see dues.
- **Customer app**: the customer sees their dues at every shop they buy from, pays, and disputes wrong entries.

Goals, in priority order: correct data model → strict tenant isolation → financial accuracy (ledger) → performance → low storage cost → maintainable NestJS + Angular code → ML-ready history.

The working folder `d:\Personal Work\Halkhata` is empty, so this is a new project.

### Confirmed decisions (from the owner's answers, v0.2)
- **D1 Payments: cash only in v1.** Shops record cash payments (an optional reference/note can hold a bKash TrxID typed by hand). The `PaymentProvider` abstraction is designed now, but **no gateway is built** until later. Platform charges (subscription, SMS packages) are also paid offline in v1, and the **platform admin records them manually**.
- **D2 FIFO allocation confirmed.** Example: Sohag owes 1,760 (invoice #1 = 1,000, invoice #2 = 760) and pays 500. Invoice #1 becomes *partial* (paid 500, due 500), invoice #2 stays *unpaid*, and the total due is 1,260.
- **D3 Responsive web only.** Angular apps that work well on phone screens (mobile-first layouts). No offline mode and no native app now. The code is kept Capacitor-friendly so it can be wrapped later.
- **D4 Shop owners can edit saved invoices at any time.** Each edit creates a new **revision** (the old version is kept). The ledger posts only the **difference** as an `INVOICE_EDIT` entry, and the customer gets an **"Your invoice was edited"** notification showing old → new. Nothing is ever overwritten silently.
- **D5 Notification rules:**
  - **In-app**: always stored, even when the customer has no account yet. They see the history once they register and verify their phone.
  - **SMS**: sent only if the shop turned SMS on **and** has SMS credits.
  - **Email**: sent whenever the customer has an email address. If there is no email, no email is sent.
  - With no account, no SMS and no email, nothing goes out; the notification is only stored.
- **D6 SMS is prepaid.** The platform buys SMS in bulk from a BTRC-licensed provider and **sells SMS packages** to shops. Each shop has an SMS credit wallet, and every SMS deducts credits by segment.
- **D7 Roles: Owner (primary admin), Manager, Staff.** The owner adds users, assigns roles and enables/disables their login. **v1 ships owner-only**; the data model and permissions support staff from day 1, and the staff UI follows in v1.1.
- **D8 KYC:**
  - **Shop owner**: an identity document is **mandatory**, either NID or birth certificate (number + scan).
  - **Shop**: name and address are **mandatory**. A trade licence scan and TIN certificate are **optional**.
  - **Customer**: NID/birth certificate is **optional**.
  - Scans go to private object storage, never into MongoDB.
- **D9 Opening balances: yes.** At onboarding the shop can enter each customer's existing paper due as an `OPENING_BALANCE` ledger entry.

### Remaining assumptions (⚑, change them if wrong)
- ⚑A1 Single currency, **BDT**. Money is stored as **integer poisha** (1 BDT = 100 poisha). Floats are never used.
- ⚑A2 Business timezone is **Asia/Dhaka**. A "day" in every report uses Dhaka boundaries. All timestamps are stored in UTC.
- ⚑A3 The UI is **Bangla + English** (i18n from day 1, Bangla by default).
- ⚑A4 For future online payments: money goes **into each shop's own merchant account**. *Stripe does not onboard Bangladesh-registered merchants*, so cards will go through SSLCommerz/ShurjoPay, plus bKash.
- ⚑A8 A customer added by a shop **does not get a global account** until they verify their phone/email themselves. They are then auto-linked to every shop that recorded that verified number.
- ⚑A10 Invoices support an optional per-line and per-invoice **discount**. **No VAT** in v1.
- ⚑A11 A shop can be used during the trial **while its KYC is "pending"**. The platform admin verifies or rejects it, and a rejected or unverified shop cannot pass from trial to paid.

### Implementation notes (changes made during Phase 1)
- **Monorepo tool: npm workspaces instead of Nx.** Windows Smart App Control on the dev machine blocks Nx's unsigned native binary. The layout is the same (apps/ + libs/); backend modules lived in `apps/api/src/modules/*` (superseded by the Phase 2 split below).
- **Quantity is stored as integer milli-units** (0.25 kg = 250) instead of Decimal128. This is exact and simpler; line totals are computed with BigInt and rounded half-up.
- **Money in JSON is an integer number of poisha** (e.g. `76000`), not a string. JavaScript numbers are exact up to 2^53, far above the 1-billion-BDT cap per amount.
- **Password hashing uses argon2id through WebAssembly** (`hash-wasm`), so no native module is needed.
- **Local RabbitMQ is on host port 5673** (15673 for the UI), because another project uses 5672.

### Implementation notes (Phase 2: split into services)
- **The owner chose separate services instead of the modular monolith** (§1 now describes this): gateway, shop-service, customer-service and admin-service, each in its own folder, on its own port, with its own database and schemas.
- **Repository pattern everywhere:** controllers → services (business rules) → repositories (all Mongoose access) → schemas. Services never inject models.
- Shared backend plumbing moved to `libs/server-core` (no business logic). Event contracts are in `libs/shared/src/events.ts`.
- Collections in §6 are now split by owner: `users`, `sessions`, `platform_admins` → gateway; shop, customer, catalog, invoice, ledger, payment and idempotency collections → shop-service; `admin_audit_logs` → admin-service. Each service has its own `outbox`.

---

## 1. Overall System Architecture

**Decision (owner, Phase 2): four services behind one gateway, one database per service.**

| Service | Port | Database | Owns |
|---|---|---|---|
| gateway | 3000 | Halkhata_gateway | users, sessions, OTP (Redis), KYC, platform-admin logins; issues JWTs; routes public traffic |
| shop-service | 3001 | Halkhata_shop | shops, members, shop customers, products, invoices + revisions, ledger, payments, idempotency, reports |
| customer-service | 3002 | Halkhata_customer | customer app API; later disputes and the notification inbox |
| admin-service | 3003 | Halkhata_admin | platform admin API; audit log of admin actions |

Why it stays safe for money: **invoices, the ledger, payments and allocation all live in shop-service**, so every money change is still one local MongoDB transaction (§11). No financial write ever spans two services, so no sagas or distributed transactions are needed.

How services talk:
1. **Synchronous HTTP** for questions that need an answer now, on `/internal/*` routes protected by a shared `x-service-token` (constant-time compared). The gateway never forwards `/internal` and strips that header from client requests. Examples: shop-service asks the gateway for a user's KYC status before creating a shop; customer-service and admin-service read and change shop data through shop-service.
2. **Asynchronous events** for facts other services may react to: transactional outbox in the producer's database → relay → RabbitMQ topic exchange `halkhata.events` (routing key = event type) → a durable queue per consumer with a dead-letter queue. Consumers are idempotent. Example: `gateway.user.registered` → shop-service links that person's customer records in every shop.

Authentication: only the gateway issues tokens. Every service verifies the HS256 access token locally with the shared secret (no call to the gateway per request), and checks the actor type (`user` vs `admin`).

Still planned as separate processes: a **notification worker** (consumes `shop.*` events) and a **scheduler** (single leader, Redis lock).

| Trade-off | Accepted cost | Mitigation |
|---|---|---|
| More moving parts to run | 4 processes + infra locally | `npm run dev` starts all four; `GET /v1/health` on the gateway reports every service |
| Network hop gateway → service | ~1 ms locally | streaming proxy (no body re-parsing) |
| Cross-service reads | an HTTP call, can fail | `InternalHttpClient`: 5 s timeout, clear 503/502 errors, request id forwarded for tracing |

## 2. Architecture Diagram

```mermaid
flowchart LR
  subgraph Clients
    A[Admin SPA]:::fe
    S[Shop PWA]:::fe
    C[Customer PWA]:::fe
  end
  A & S & C -->|HTTPS JSON, one origin| GW[gateway :3000<br/>logins, KYC, JWT, routing]
  GW -->|/v1/shops/**| SH[shop-service :3001]
  GW -->|/v1/me/accounts/**| CU[customer-service :3002]
  GW -->|/v1/admin/**| AD[admin-service :3003]
  GW --- GDB[(Halkhata_gateway)]
  GW --- R[(Redis: OTP, rate limits)]
  SH --- SDB[(Halkhata_shop)]
  CU --- CDB[(Halkhata_customer)]
  AD --- ADB[(Halkhata_admin)]
  SH -->|/internal/users| GW
  CU -->|/internal/customer-accounts| SH
  AD -->|/internal/users| GW
  AD -->|/internal/shops| SH
  GW -->|outbox: gateway.user.*| Q[[RabbitMQ halkhata.events]]
  SH -->|outbox: shop.*| Q
  Q -->|gateway.user.registered| SH
  Q -.->|shop.* (Phase 4)| W[notification worker]
  W --> SMS[SMS / Email / Push]
  classDef fe fill:#e8f0ff
```

## 3. The Three Apps & How They Communicate

- All three apps call **the gateway only**. Route groups and who answers them:
  - `/v1/auth/**`, `/v1/admin/auth/**`, `/v1/me` (profile, KYC): the gateway itself.
  - `/v1/shops/:shopId/**`, `/v1/units`: shop-service. Tenant = `shopId` from the path, checked against membership by `ShopAccessGuard`.
  - `/v1/me/accounts/**`: customer-service, which asks shop-service for the user's linked accounts; shop-service proves the account belongs to that user before returning anything.
  - `/v1/admin/**`: admin-service, admin tokens only.
- The apps never talk to each other directly. Cross-app effects (an invoice reaching the customer inbox, a dispute reaching the shop) are **domain events → outbox → RabbitMQ → consumer**.
- One person can be both a shop owner and a customer (same `users` record in the gateway). The app they log into picks the context.

## 4. Backend Structure

```
apps/
  gateway/            main.ts; modules: auth, admin-auth, users, internal, proxy, events, health
  shop-service/       modules: shops, customers, catalog, finance, reports, platform (idempotency),
                      events (outbox relay, user.registered consumer), internal, health; clients/gateway.client.ts
  customer-service/   modules: accounts, health; clients/shop-service.client.ts
  admin-service/      modules: kyc, shops, audit, health; clients/gateway.client.ts, shop-service.client.ts
  (planned) notification-worker/, scheduler/
libs/
  server-core/        config (zod), logger (pino), request context, RFC 7807 errors, pagination, auth guards,
                      InternalHttpClient, tenant plugin, transactions, outbox schema + relay, RabbitMQ
  shared/             money, contact, roles, time, units, event contracts — used by backend and Angular
```
Each feature folder: `schemas/ repositories/ services/ controllers/ dto.ts views.ts`.
Rules: only repositories touch Mongoose models. Services never read another service's database; they call its `/internal` API or consume its events. Inside shop-service, only `LedgerService` writes `ledger_entries` or changes balances.

## 5. Angular Project Structure

**Decision: one Nx monorepo with 3 Angular apps + shared libs** (and the NestJS apps in the same repo).

| Option | Verdict |
|---|---|
| 3 separate repos | Duplicated UI/auth/types, version drift. ✗ |
| 1 Angular app with role-based areas | Admin code ships to shop phones (bigger bundle, larger security surface), and releases are coupled. ✗ |
| **Nx monorepo, 3 apps, shared libs** | Shared UI kit + API types, independent builds/deploys, `nx affected` keeps CI fast. ✓ |

```
apps/admin-web  apps/shop-web  apps/customer-web     (responsive, mobile-first; Capacitor-wrappable later per D3)
libs/web/
  ui/            design system: buttons, table, money-input, qty-input, date, dialogs (standalone, OnPush)
  data-access/   typed API clients (generated from OpenAPI), auth interceptor, refresh logic
  auth/          login/OTP flows, guards
  i18n/          bn/en
  util/          money/format pipes, Dhaka date utils
apps/shop-web/src/app/features/{dashboard,customers,invoices,payments,products,reports,disputes,settings}
```
Patterns: standalone components, lazy `loadChildren` per feature, **signals for component/feature state** (`signal`, `computed`, a small signal-based store per feature), RxJS only at the HTTP/stream edges (`toSignal`), strict TS, OnPush everywhere. The invoice entry screen is optimized for phone use: product typeahead, numeric keypad, running total, and a credit-limit warning before saving.

---

## 6. MongoDB Collection Design

Conventions: `_id: ObjectId`. Every tenant document has a **`shopId` (ObjectId, required)**. Money is `Int64` poisha. Quantity is `Decimal128` (to allow 0.25 kg); line totals are rounded half-up to whole poisha. Every document has `createdAt` and `updatedAt`. Soft-deletes use `archivedAt`. Schemas use `strict` and `$jsonSchema` validators on the financial collections.

The 20 suggested entities become **17 collections**. Merges: CreditLimits → `shop_customers`; InvoiceItems → embedded in `invoices`; ProductCategories → embedded in `shops`; NotificationPreferences → embedded in their owners; PaymentTransactions → `payments.attempts` + `gateway_events`; ShopOwners → `users` + `shop_members`; SubscriptionPayments → `billing_invoices.payments`.

### Identity & tenancy
**1. `platform_admins`**: SaaS staff. Kept separate from `users` so a customer bug can never escalate to admin.
`{email, passwordHash, totpSecretEnc, role: 'super'|'support'|'finance', status, lastLoginAt}` · idx: `email` unique · retention: permanent.

**2. `users`**: the global person (customer and/or shop owner). **One record per real human.**
`{phone (E.164, nullable), phoneVerifiedAt, email (lowercased, nullable), emailVerifiedAt, passwordHash, name, dob, address, locale, status, notificationPrefs:{sms,email,push,inApp}, pushTokens:[≤5],
  kyc:{docType:'nid'|'birth_certificate', numberEnc (AES-GCM), numberLast4, nameOnDoc, frontFileKey, backFileKey, status:'none'|'pending'|'verified'|'rejected', rejectReason, verifiedBy, verifiedAt}}`
KYC (D8): **required before a user can own a shop** (enforced in `POST /shops` / onboarding wizard), optional for customers. NID numbers are stored encrypted plus last4 only for display/search; scans live in a private S3-compatible bucket (Cloudflare R2 / S3), served only through short-lived signed URLs to the owner and platform admins. Optional idx `{"kyc.status":1}` partial `pending` (admin review queue).
idx: `{phone:1}` unique **partial** (phone exists), `{email:1}` unique partial. Query: login, link-by-phone. Retention: permanent; GDPR-style anonymize on account deletion (financial history keeps the shop's snapshot name).

**3. `sessions`**: refresh-token families.
`{userId, actorType:'user'|'admin', familyId, tokenHash, expiresAt, revokedAt, ua, ip}` · idx: `{tokenHash:1}` unique, `{userId:1}`, **TTL on `expiresAt`**.
(OTP codes and rate counters live in **Redis** with TTL, never in Mongo.)

**4. `shops`**: the tenant root.
`{name*, slug, phone, email, address*{line, area, upazila, district, division, postCode}, businessType, ownerUserId, status:'trial'|'active'|'past_due'|'suspended'|'deactivated',
  documents:{tradeLicense?:{number, fileKey, expiresAt}, tin?:{number, fileKey}}, verification:{status:'pending'|'verified'|'rejected', reviewedBy, reviewedAt, note},
  settings:{defaultCreditLimit, creditPolicy:'warn'|'block', invoicePrefix, reminderDays, smsEnabled:bool, smsLanguage:'bn'|'en'}, 
  smsCredits:Int64 (prepaid segments balance, projection of sms_credit_entries), categories:[{_id,name}] (cap 200), customUnits:[≤50], invoiceSeq:Int64, paymentGateways:[] (future), subscriptionId}`
(* = mandatory, D8.) The "≥1 channel" rule is satisfied automatically: in-app is always on (D5), SMS is a shop toggle, and email depends on whether the customer has an address.
idx: `{slug:1}` unique, `{ownerUserId:1}`, `{status:1, createdAt:-1}` (admin lists). Embedding categories/units is fine because they are small and bounded and always read with the shop. Cached in Redis.

**5. `shop_members`**: owner/staff membership (N:M user↔shop).
`{shopId, userId, role:'owner'|'manager'|'staff', permissions:[...overrides], status}` · idx: `{shopId:1,userId:1}` unique, `{userId:1}` (my shops). Cached `membership:{userId}:{shopId}` in Redis for 5 minutes, busted on change.

### Customers
**6. `shop_customers`**: **the shop-specific customer relationship.** This is the key collection.
`{shopId, userId (nullable until claimed), phone, email, displayName (as the shop knows them), address, note, status, idDoc?:{type:'nid'|'birth_certificate', numberEnc, last4, fileKey?} (optional, D8), creditLimit (null → shop default), balance:Int64 (projection of the ledger, + = customer owes), ledgerSeq:Int64, lastInvoiceAt, lastPaymentAt, oldestUnpaidAt, notifyOptOut:{sms,email}, version}`
- Not duplicated: global identity lives in `users`. Here we keep only what this shop needs, including its own display name (so shops can't overwrite each other's naming).
- Phone/email are kept here as well because the shop must be able to message a customer **before** that customer has an account (A8). On claim, `userId` is set.
- idx: `{shopId:1, phone:1}` unique partial · `{shopId:1, email:1}` unique partial · `{shopId:1, balance:-1}` (top debtors) · `{shopId:1, oldestUnpaidAt:1}` partial `balance>0` (overdue) · `{userId:1}` (customer app: my shops) · `{shopId:1, displayName:1}` with collation for name search (or Atlas Search later).
- `balance` is a **cached projection**, updated only inside the same transaction as the ledger entry. It is never edited directly, and reconciliation verifies it (§11).

### Catalog
**7. `products`**: `{shopId, name, nameBn, categoryId, unit:'kg'|'litre'|'piece'|'packet'|...|custom, price:Int64 (per unit), sku, barcode, archivedAt, priceHistory:[{price, from}] (last 20, capped with $slice)}`
idx: `{shopId:1, archivedAt:1, name:1}` (list + typeahead prefix), `{shopId:1, barcode:1}` unique partial.
Price history: **invoice snapshots are the real historical record**. `priceHistory` is a capped convenience for the UI and ML price elasticity. Full changes also go to `audit_logs`. No separate price collection is needed.

### Sales & money
**8. `invoices`**: one document per sale, **items embedded** (always read together, bounded, cap 300 lines; a validator rejects more).
```
{shopId, shopCustomerId, number:"SH-000123" (per-shop seq), issuedAt (SERVER time), status:'posted'|'void',
 revision:Int (1 = original, +1 per edit), editedAt, editedBy, editCount,
 paymentStatus:'unpaid'|'partial'|'paid', 
 customerSnapshot:{name, phone},           // as printed
 items:[{_id, productId, name, unit, qty:Decimal128, unitPrice:Int64, discount:Int64, lineTotal:Int64}],
 subtotal, discount, total:Int64, paidAmount:Int64, dueAmount:Int64,
 note, createdBy, voidedBy, voidReason, voidedAt, replacesInvoiceId, idempotencyKey, ledgerEntryId}
```
**Snapshot fields**: item `name`, `unit`, `unitPrice`, `qty`, `lineTotal`, `customerSnapshot`, `total`. They are copied from the product at save time, so they survive later product renames and price changes, and they match the printed receipt. `productId` is kept as a reference for analytics.
**Editing (D4)**: the invoice document always holds the **current revision**. Before an edit is applied, the previous revision is copied **whole** into `invoice_revisions` (below), so the full history is preserved and disputes can point to the exact revision the customer saw. `paymentStatus/paidAmount/dueAmount` change only through the ledger service.
idx: `{shopId:1, issuedAt:-1}` (daily list, pagination) · `{shopId:1, shopCustomerId:1, issuedAt:-1}` (customer history) · `{shopId:1, number:1}` unique · `{shopId:1, idempotencyKey:1}` unique partial · `{shopCustomerId:1, paymentStatus:1, issuedAt:1}` partial `paymentStatus≠paid` (FIFO allocation).
Retention: permanent while the shop is active (legal/financial; BD typically 6+ years). After 2 years → online archive tier (§18).

**8b. `invoice_revisions`**: prior versions of edited invoices. Only edited invoices get documents here, so storage grows with edits, not with sales.
`{shopId, invoiceId, revision, items[...snapshot], subtotal, discount, total, replacedAt, replacedBy, editReason, ledgerEntryId (the INVOICE_EDIT entry that followed)}`
idx `{invoiceId:1, revision:1}` unique · `{shopId:1, replacedAt:-1}` (owner's "edited invoices" audit view). Retention: same as invoices (financial evidence).
Why a separate collection rather than embedding: 300 lines × N revisions could approach large document sizes, and 99% of invoice reads don't need the history.

**9. `ledger_entries`**: **append-only, the source of financial truth.**
```
{shopId, shopCustomerId, seq:Int64 (per customer, gapless), type:'INVOICE'|'INVOICE_EDIT'|'PAYMENT'|'ADJUSTMENT_DEBIT'|'ADJUSTMENT_CREDIT'|'VOID'|'REFUND'|'OPENING_BALANCE',
 amount:Int64 (signed: + increases what the customer owes), balanceAfter:Int64,
 refType:'invoice'|'payment'|'dispute'|'manual', refId, reversesEntryId, memo, createdBy, createdAt}
```
idx: `{shopCustomerId:1, seq:1}` **unique** (concurrency guard + statement order) · `{shopId:1, createdAt:-1}` (shop day book) · `{refType:1, refId:1}`.
Never updated or deleted (app role has no update/delete rights on this collection; enforced by a Mongoose middleware that throws). Retention: permanent.

**10. `payments`**: money received from a customer (cash, manual bKash, or online).
```
{shopId, shopCustomerId, amount:Int64, method:'cash'|'bkash_manual'|'bank'|'online', provider:'bkash'|'sslcommerz'|'stripe'|null,
 status:'pending'|'succeeded'|'failed'|'refunded', providerRef, externalRef (bKash TrxID typed by owner),
 allocations:[{invoiceId, amount}] (bounded: ≤ number of open invoices, cap 100; leftover = advance credit),
 attempts:[{at, status, providerRef, error}] (cap 10), receiptNo, idempotencyKey, initiatedBy:'shop'|'customer', ledgerEntryId, receivedAt}
```
idx: `{shopId:1, receivedAt:-1}` · `{shopId:1, shopCustomerId:1, receivedAt:-1}` · `{shopId:1, idempotencyKey:1}` unique · `{provider:1, providerRef:1}` unique partial · `{status:1, createdAt:1}` partial `pending` (stale-payment sweeper).

**11. `gateway_events`**: raw webhooks/IPN, used for dedupe + audit. `{provider, eventId, type, payloadEnc, signatureOk, processedAt, paymentId}` · idx `{provider:1,eventId:1}` unique · retention: 13 months (TTL on `expireAt`), then cold archive.

### Disputes
**12. `disputes`**: `{shopId, shopCustomerId, invoiceId, itemId?, reason:'qty'|'price'|'not_purchased'|'other', claimed:{qty, amount}, status:'open'|'shop_responded'|'resolved_adjusted'|'resolved_rejected'|'withdrawn', messages:[{by:'customer'|'shop', text, at}] (cap 50), resolution:{adjustmentEntryId, amount, by, at}, openedAt}`
idx `{shopId:1,status:1,openedAt:-1}` · `{shopCustomerId:1, openedAt:-1}` · `{invoiceId:1}`. The original invoice is untouched. A resolution posts an `ADJUSTMENT_CREDIT` through the ledger.

### Notifications
**13. `notifications`**: one document per (event × recipient). It is both the **in-app inbox and the delivery log** (merged to avoid two writes).
`{shopId, recipient:{userId?|shopCustomerId?, phone?, email?}, event:'invoice.created'|..., dedupeKey, templateKey, params, channels:[{ch:'sms'|'email'|'push'|'inapp', status:'queued'|'sent'|'delivered'|'failed'|'skipped', providerMsgId, segments, costPoisha, attempts, lastError}], readAt, expireAt}`
idx `{dedupeKey:1}` unique (e.g. `invoice.created:<invoiceId>:<recipient>`, so there are no duplicates) · `{"recipient.userId":1, createdAt:-1}` (inbox) · `{shopId:1, createdAt:-1}` · **TTL `expireAt`** = 180 days (cost retained via usage counters).

**14. `notification_templates`**: platform-level, small, cached. `{key, channel, locale, body, version, active}` · idx `{key:1,channel:1,locale:1,version:-1}`.

### Billing (SaaS)
**15. `plans`**: configurable pricing; never hard-coded. `{code, name, monthlyPrice:Int64, trialDays, smsUnitPrice, emailFreeQuota, emailUnitPrice, features:{maxStaff,...}, effectiveFrom, active}` (new price → new version doc, so old subscriptions keep their snapshot).

**16. `subscriptions`**: one current document per shop + history via `billing_invoices`. `{shopId (unique), planCode, planSnapshot{prices...}, status:'trialing'|'active'|'past_due'|'grace'|'suspended'|'cancelled', trialEndsAt, currentPeriodStart, currentPeriodEnd, graceEndsAt, autoRenew, renewalMethod:{provider, agreementIdEnc}, history:[{at,from,to,reason}] (cap 100)}` · idx `{shopId:1}` unique, `{status:1, currentPeriodEnd:1}` (renewal cron).

**17. `billing_invoices`**: platform → shop invoices. `{shopId, period:'2027-03', lines:[{type:'subscription'|'sms'|'email', qty, unitPrice, amount}], total, status:'open'|'paid'|'void'|'uncollectible', dueAt, payments:[{provider, ref, amount, status, at}] (cap 10), idempotencyKey}` · idx `{shopId:1, period:1}` unique, `{status:1,dueAt:1}`.

**18. `sms_packages`**: platform-defined, configurable (D6). `{code, name, credits (segments), price:Int64, validityDays|null, active, sortOrder}`. Tiny and cached.

**19. `sms_credit_entries`**: append-only wallet ledger per shop (the same pattern as the customer ledger).
`{shopId, type:'PURCHASE'|'USAGE'|'REFUND_FAILED'|'ADMIN_ADJUST'|'EXPIRY'|'TRIAL_GRANT', credits:Int64 (signed), balanceAfter, packageCode?, pricePaid?, paymentRef? (admin-recorded cash/bKash), notificationId?, by, at}`
idx `{shopId:1, at:-1}`. Retention: PURCHASE/ADJUST permanent. USAGE entries are **aggregated daily** (one `USAGE` entry per shop per day with the summed segments, not one per SMS), which keeps the collection small. Per-SMS detail lives in `notifications` (180-day TTL).
Sending: an atomic `findOneAndUpdate(shops {_id, smsCredits: {$gte: segments}}, {$inc: {smsCredits: -segments}})` **reserves** the credits before calling the provider. If the provider fails permanently, the credits are refunded. With no credits, the SMS channel is `skipped:'NO_CREDITS'`, the shop is warned (in-app banner + email at a 10% threshold), and email/in-app still go out.

### Supporting
- **`usage_counters`**: `{shopId, period:'2027-03', sms:{count, segments, costPoisha}, email:{count}, push:{count}}`, updated with `$inc`, unique `{shopId,period}`. Cheap metering; the monthly bill reads it.
- **`daily_stats`**: rollups (rebuildable, derived): `{shopId, date:'2027-03-14', kind:'shop'|'product', productId?, salesAmount, salesQty, invoiceCount, collected, newDue, customersServed}` · unique `{shopId,kind,date,productId}`. Feeds every daily/weekly/monthly report so dashboards never scan invoices.
- **`audit_logs`**: non-financial changes (settings, product edits, member changes, admin actions). `{shopId?, actor, action, entity, entityId, diff, ip, at}` · idx `{shopId:1, at:-1}` · TTL 2 years, exported to cold storage first.
- **`outbox`**: transactional outbox. `{event, aggregateId, payload, createdAt, publishedAt}` · idx `{publishedAt:1, createdAt:1}` partial unpublished · TTL 7 days after publish.

(That is 19 core + `invoice_revisions` + 4 supporting = 24 collections. Several are tiny: plans, templates, sms_packages, platform_admins. `gateway_events` is **not created until online payments are added** (D1).)

## 7. Entity Relationship Diagram

```mermaid
erDiagram
  USERS ||--o{ SHOP_MEMBERS : "works at"
  SHOPS ||--o{ SHOP_MEMBERS : has
  USERS |o--o{ SHOP_CUSTOMERS : "claims (verified phone)"
  SHOPS ||--o{ SHOP_CUSTOMERS : has
  SHOPS ||--o{ PRODUCTS : sells
  SHOP_CUSTOMERS ||--o{ INVOICES : buys
  INVOICES ||--|{ INVOICE_ITEMS : "embeds"
  PRODUCTS ||--o{ INVOICE_ITEMS : "ref + snapshot"
  SHOP_CUSTOMERS ||--o{ LEDGER_ENTRIES : "account"
  INVOICES ||--|| LEDGER_ENTRIES : "INVOICE/VOID"
  PAYMENTS ||--|| LEDGER_ENTRIES : PAYMENT
  SHOP_CUSTOMERS ||--o{ PAYMENTS : pays
  PAYMENTS }o--o{ INVOICES : "allocations"
  INVOICES ||--o{ DISPUTES : "disputed in"
  DISPUTES |o--o| LEDGER_ENTRIES : "adjustment"
  SHOPS ||--|| SUBSCRIPTIONS : has
  PLANS ||--o{ SUBSCRIPTIONS : priced_by
  SHOPS ||--o{ BILLING_INVOICES : billed
  SHOPS ||--o{ USAGE_COUNTERS : metered
  SHOPS ||--o{ NOTIFICATIONS : emits
  SHOPS ||--o{ DAILY_STATS : rollup
```

## 8. Relationship Rules (embed vs reference)
- **Embed** when the data is read together, is bounded, and is owned by the parent: invoice items, payment allocations/attempts, dispute messages, shop categories/settings, plan snapshot in subscription.
- **Reference** when it is unbounded or has its own lifecycle: invoices→customer, ledger→customer, payments, notifications.
- **Never** keep unbounded arrays on a parent (no `customer.invoices[]`, no `shop.customers[]`). Every embedded array has a documented cap enforced by the validator.
- **Snapshot (deliberate duplication)** only where history matters legally: invoice item name/unit/price, customer name/phone on the invoice, plan prices on the subscription.
- **Derived/cached values** (balance, paidAmount, daily_stats) can always be rebuilt from the ledger and invoices, and a reconciliation job checks them.

## 9. Indexing Strategy
- **Every tenant index starts with `shopId`** (an equality prefix), then a sort field. This follows ESR (Equality, Sort, Range).
- **Pagination**: keyset/cursor on `(issuedAt, _id)`, never `skip` on big collections. The cursor is an opaque base64 of the last sort values.
- **Partial indexes** for "hot subsets": unpaid invoices, pending payments, overdue customers (`balance>0`), unpublished outbox. These keep the indexes small.
- **Unique indexes** carry the correctness rules: `(shopCustomerId, seq)`, `(shopId, idempotencyKey)`, `(provider, providerRef)`, `(shopId, phone)`, `dedupeKey`.
- **TTL**: sessions, outbox, notifications, gateway_events, audit_logs (after export).
- Budget: ≤5 indexes per hot collection. `$indexStats` is reviewed monthly and unused ones are dropped. Text search starts as prefix-regex on `name` (anchored, index-backed) and moves to Atlas Search if needed.

## 10. Multi-Tenant Isolation

| Option | Verdict |
|---|---|
| DB per tenant | Thousands of DBs means huge file, connection and index overhead in Mongo, and painful migrations. ✗ |
| Collection per tenant | Same problem, it hits namespace limits. ✗ |
| **Shared collections + `shopId` discriminator (chosen)** | Scales to millions of tenants and is shard-friendly. Isolation must be enforced in code (below). ✓ |

Enforcement in layers:
1. **Route**: all shop endpoints are `/v1/shops/:shopId/...`. `ShopMemberGuard` loads membership (Redis-cached), checks role/permission, and rejects otherwise with 404 (not 403, to avoid leaking that the shop exists).
2. **Context**: the guard stores `{shopId, userId, role}` in **AsyncLocalStorage**.
3. **Repository**: a `TenantRepository<T>` base class always merges `shopId` into filters/inserts. Services never build raw tenant queries.
4. **Mongoose tenant plugin (safety net)**: on every `find/update/delete/aggregate` of a tenant model, it **throws if the filter has no `shopId`** or if it differs from the context. Explicit `.crossTenant()` is allowed only in admin/worker code and is audited.
5. **IDs from the body are never trusted**: `shopCustomerId`/`productId` lookups always include `shopId`, so a foreign ID returns not-found.
6. **Customer scope**: `/v1/me` resolves `shopCustomerIds` where `userId = me`, and every query filters by those IDs.
7. **Tests**: an automated cross-tenant test suite tries every endpoint with another shop's IDs.

## 11. Ledger & Financial Consistency

**Model:** per-customer-account, append-only ledger. `shop_customers.balance` is a projection that is updated **atomically in the same transaction** as each entry.

**Posting algorithm (`LedgerService.post`)**, inside a MongoDB multi-document transaction (`readConcern: snapshot`, `writeConcern: majority`):
1. `findOneAndUpdate(shop_customers {_id, shopId}, {$inc:{balance:+amt, ledgerSeq:1}}, {returnDocument:'after'})`. This **takes a write lock on the account document**, so concurrent postings for the same customer serialize, and Mongo aborts one with a `WriteConflict` that we retry (up to 5 times, with jittered backoff).
2. Insert `ledger_entries {seq: newSeq, balanceAfter: newBalance, ...}`. The unique `(shopCustomerId, seq)` is a second guard.
3. Insert/update the business document (invoice / payment / dispute resolution) + outbox event.
4. Commit. Only after the commit are events published.

Different customers never contend with each other, so throughput scales with the number of customers.

**Credit limit**: checked in step 1 with a conditional filter (`balance + amt <= limit`) when policy = `block`. With `warn`, the API returns `warnings:[CREDIT_LIMIT_EXCEEDED]` and the UI asks for confirmation (`confirmOverLimit:true`).

**Idempotency**: every mutating POST requires an `Idempotency-Key` header (UUID generated by the client per form submission). Flow: a unique index on `(shopId, idempotencyKey)` + a Redis fast-path that caches the response for 24 hours. A retry returns the original response. Double-taps on a slow 3G phone therefore never double-bill.

**Allocation (A5)**: when a payment posts, in the same transaction, iterate the unpaid invoices oldest first (partial index), set `paidAmount/paymentStatus`, and write `payments.allocations`. Any leftover becomes advance credit (negative balance) that auto-applies to the next invoice.

**Edit (D4)**: in one transaction:
1. Copy the current revision to `invoice_revisions`.
2. Recompute the new lines and total on the server.
3. `delta = newTotal − oldTotal`, then `ledger.post(INVOICE_EDIT, delta, refId=invoice)`. The delta can be positive or negative; a zero delta still records the revision but posts no entry.
4. If `newTotal < paidAmount`, the excess paid becomes advance credit and is FIFO-applied to other unpaid invoices.
5. `revision++`.
6. Write the outbox event `invoice.edited {old total, new total, changed lines}`.

**Void (cancel whole invoice)**: post a `VOID` entry with `-invoice.total` and `reversesEntryId`, set invoice `status:'void'`, and release its allocations back to credit (re-allocated FIFO). The customer is notified.

**Opening balance (D9)**: when a customer is created with a prior due, post an `OPENING_BALANCE` entry with no invoice. FIFO treats it as the oldest debt via a synthetic "opening" invoice document (`number: "OB-…"`, no items, `issuedAt` = the date the shop entered). This keeps allocation and aging logic uniform. Bulk CSV import for onboarding comes in v1.1.

**Walk-through (D2)**: the opening balance OB = 1,000 and invoice #1 = 760, so the balance is 1,760. Cash payment 500 → `PAYMENT −500`, allocation `[OB: 500]`, so OB is *partial* (due 500), #1 stays *unpaid*, and the balance is 1,260. If #1 is later edited from 760 to 710, `INVOICE_EDIT −50` makes the balance 1,210 and the customer gets an "invoice edited 760 → 710" notification.

**Reconciliation**:
- Nightly job (per shop, batched): for each customer touched that day, check `balance == Σ ledger.amount`, `last.balanceAfter == balance`, the seq is gapless, and `Σ invoice.dueAmount (posted) == max(balance,0)` (under FIFO). Mismatches → alert + `reconciliation_issue` audit record. **The job never auto-fixes**; a human fixes via an adjustment entry.
- Gateway reconciliation: a daily pull of the provider settlement report, matched against `payments` by `providerRef`.

## 12. Invoice Creation Workflow
```mermaid
sequenceDiagram
  participant UI as Shop PWA
  participant API
  participant DB as MongoDB (txn)
  participant Q as RabbitMQ
  participant W as Worker
  UI->>API: POST /shops/:id/invoices (Idempotency-Key, customer, items[productId, qty, unitPrice?])
  API->>API: auth + tenant guard, validate DTO, load products (shopId-scoped)
  API->>API: build snapshot lines, compute totals in poisha (server-side, client totals ignored)
  API->>DB: BEGIN; $inc shop.invoiceSeq → number; ledger.post(INVOICE,+total); insert invoice; allocate advance credit; insert outbox(invoice.created)
  DB-->>API: COMMIT
  API-->>UI: 201 {invoice, newBalance, warnings[]}
  API--)Q: outbox relay publishes invoice.created
  Q--)W: notify consumer → resolve channels (shop ∩ customer prefs), render template, send SMS/email/push, write notifications + usage_counters
  Q--)W: rollup consumer → $inc daily_stats (shop + per product)
```
The server sets `issuedAt` (the client time is ignored). The unit price defaults to the product price but can be overridden per line (a bargain at the counter), and the override is recorded in the snapshot. The invoice number comes from a per-shop counter (`$inc` on the shop doc inside the txn). This is the only hot shop-level document; it holds one counter, and at ~1 invoice/s per shop it is fine.

## 13. Payment Workflow
**v1 = cash only (D1).** The online flow below is the **future design**, kept so the data model doesn't have to change later.
- **Cash (v1)**: `POST /shops/:id/payments` → txn: ledger.post(PAYMENT, -amt) + FIFO allocation + payment `succeeded` + outbox(payment.recorded) → receipt.
- **Online (Phase 4)**: the customer taps Pay → `POST /me/shops/:shopId/payments/intents` → a `payments` doc is created as `pending` (with an idempotency key) → `PaymentProvider.createCheckout()` → redirect to bKash/SSLCommerz → **webhook/IPN** arrives at `/v1/webhooks/:provider` → verify signature/hash + **server-side verify call** to the provider (never trust the redirect) → insert `gateway_events` (unique eventId, so duplicates are ignored) → in a txn, mark the payment `succeeded` + ledger.post + allocation. A sweeper queries the provider for `pending` payments older than 30 minutes.
- **Abstraction**: `interface PaymentProvider { createCheckout(); verify(); parseWebhook(); refund(); }` with adapters `BkashProvider`, `SslCommerzProvider`, `StripeProvider`. The provider is selected per shop from `shops.paymentGateways`. Card data never touches our servers (hosted checkout only, so PCI scope is SAQ-A).
- Refunds post a `REFUND` (+amt) entry.

## 14. Notification Architecture
- **Channel rules (D5)**, evaluated per recipient by the dispatcher:

| Channel | Sent when | Otherwise |
|---|---|---|
| In-app | **Always stored** (keyed to `shopCustomerId`, so it is visible after the customer registers/claims) | n/a |
| SMS | shop `smsEnabled` **and** customer has a phone **and** `smsCredits ≥ segments` **and** customer hasn't opted out | `skipped` (reason recorded) |
| Email | customer has an email address (and hasn't opted out) | `skipped:NO_EMAIL` |
| Push | customer has a registered device (future, with a mobile app) | skipped |

  A customer with no account, no SMS and no email gets the notification stored only, and nothing is sent.
- **Trigger**: domain events from the outbox (`invoice.created`, `invoice.edited`, `payment.recorded`, `invoice.voided`, `dispute.opened/resolved`, `reminder.due`). "Balance changed" is folded into the invoice/payment messages, not sent separately, which avoids SMS spam and cost.
- **Channel resolution**: `shop.settings.notifyChannels` ∩ customer prefs (`users.notificationPrefs` or `shop_customers.notifyOptOut`) ∩ availability (a customer without the app gets no push). Rule: a shop must keep ≥1 channel enabled (validator + API).
- **Queues (RabbitMQ)**: exchange `events` (topic) → queues `notify.dispatch`, `notify.sms`, `notify.email`, `notify.push`, `rollups`, `billing`. Each queue has a **retry queue with TTL backoff** (1m, 5m, 30m) and a **DLQ** after 5 attempts. Prefetch is tuned per provider rate limit.
- **Idempotency**: `notifications.dedupeKey` is unique. Consumers are idempotent (at-least-once delivery from the queue).
- **Providers**: `SmsProvider` (adapters for local BD gateways, e.g. SSL Wireless, BulkSMSBD, Alpha SMS), `EmailProvider` (Amazon SES), `PushProvider` (FCM Web Push). Delivery receipts come back via webhooks and update status.
- **Cost tracking**: segments are computed before sending (Bangla = UCS-2, 70 chars/segment, so Bangla SMS uses ~2× the credits; English = 160). Credits are deducted from the shop's **prepaid wallet** (D6, §6 #19). The platform's actual provider cost is stored per message and in `usage_counters`, so the admin can see the margin per package.
- **Templates**: in the DB with versions and locale, cached in Redis, rendered with a safe templating engine (no code execution).
- **Reminders**: the scheduler finds customers with `oldestUnpaidAt < now - shop.reminderDays` (partial index) and enqueues reminders, throttled to at most 1 per customer per N days.

## 15. Subscription & Billing
- State machine: `trialing (plan.trialDays=60) → active → past_due (payment failed / unpaid at period end) → grace (N days, configurable, default 7, full access + banner) → suspended (read-only: can view and record payments, cannot create invoices; data is never deleted) → deactivated (after 90 days; data retained per policy)`. Reactivating at any point pays the open invoice.
- Monthly at period end: the scheduler creates a `billing_invoice` for the plan price (idempotent on `(shopId, period)`). **SMS is not on the monthly bill**: it is prepaid through packages (D6). Email is free in v1, and a quota can be added later through `plans`.
- **SMS package purchase (v1, offline payment)**: the shop picks a package in the app → a `billing_invoice` of type `sms_package` is created as `open` → the shop pays the platform (cash/bKash personal/bank) → the **platform admin marks it paid** (enters the reference) → in one transaction, the invoice is set to `paid` and `sms_credit_entries PURCHASE +credits` + `shops.smsCredits += credits`. Later the online gateway replaces the manual step without changing the model.
- **Renewal (v1)**: manual. Reminders go out at 7, 3 and 1 days before expiry, and the admin records the payment. Auto-renew (bKash tokenized agreement) comes when online payments arrive.
- **Trial**: a configurable `plans.trialDays` (default 60) + an optional `TRIAL_GRANT` of free SMS credits (configurable, e.g. 50).
- **Configurable pricing**: `plans` are versioned. Admin changes create a new version effective from a date, and existing subscriptions migrate at their next renewal (with notice). Upgrade/downgrade applies at the period end (MVP: one plan; the structure supports more).
- **Pricing suggestion**: SMS = provider cost (~0.25–0.40 BDT/segment) + margin → charge ~0.50 BDT/segment. Email: the first 1,000/month are free, then 0.05 BDT each (SES costs ~0.012 BDT). In-app/push is free (FCM is free; infra cost is negligible).
- Plan enforcement: a `SubscriptionGuard` reads the shop status from Redis and blocks write endpoints when suspended.

## 16. API Structure (REST, `/v1`)
**Conventions**: JSON. Money is sent as integer poisha strings (`"76000"`), never floats. Quantity is a decimal string. ISO-8601 UTC timestamps. List responses: `{data:[...], page:{nextCursor, limit}}`. Filters are query params (`?from=&to=&status=&customerId=`), `limit ≤ 100`. Errors use RFC 7807: `{type, title, status, code:'CREDIT_LIMIT_EXCEEDED', detail, errors:[{field,msg}], traceId}`. `Idempotency-Key` is required on financial POSTs. `If-Match`/version is used on profile updates (optimistic concurrency).

```
Auth (shared)       POST /auth/register · /auth/otp/request · /auth/otp/verify · /auth/login · /auth/refresh · /auth/logout · /auth/password/reset
                    GET/PATCH /me/profile
Admin               POST /admin/auth/login (+TOTP)
                    GET  /admin/dashboard (counts, MRR, usage)
                    GET  /admin/shops?status= · GET /admin/shops/:id · POST /admin/shops/:id/{activate|suspend|deactivate}
                    GET  /admin/shops/:id/subscription · /admin/shops/:id/billing-invoices
                    CRUD /admin/plans · GET/PATCH /admin/settings (trial days, grace days)
                    GET  /admin/usage?period= · /admin/payments · /admin/notifications/stats · /admin/health
                    CRUD /admin/notification-templates
                    GET  /admin/kyc?status=pending · POST /admin/kyc/:userId/{verify|reject} · POST /admin/shops/:id/verification/{verify|reject}
                    CRUD /admin/sms-packages · POST /admin/billing-invoices/:id/mark-paid {method, reference, amount}
                    POST /admin/shops/:id/sms-credits/adjust {credits, reason}
Shops               POST /shops (register a shop for the current user) · GET /shops (my shops)
                    GET/PATCH /shops/:shopId · PATCH /shops/:shopId/settings · /settings/notifications
                    GET/POST/PATCH/DELETE /shops/:shopId/members
                    GET /shops/:shopId/subscription · GET /shops/:shopId/billing-invoices · POST /shops/:shopId/billing-invoices/:id/pay
Customers           POST /shops/:shopId/customers · GET /shops/:shopId/customers?q=&phone=&hasDue=&sort=balance
                    GET  /shops/:shopId/customers/lookup?phone=   (find existing or prefill)
                    GET/PATCH /shops/:shopId/customers/:cid · POST .../:cid/{activate|deactivate}
                    PATCH /shops/:shopId/customers/:cid/credit-limit
                    GET  /shops/:shopId/customers/:cid/ledger?cursor= · /invoices · /payments · /statement.pdf
Products            CRUD /shops/:shopId/products (DELETE = archive) · GET ?q= typeahead
                    CRUD /shops/:shopId/categories · GET /shops/:shopId/products/:pid/sales
Invoices            POST /shops/:shopId/invoices · GET /shops/:shopId/invoices?from=&to=&customerId=&paymentStatus=
                    GET  /shops/:shopId/invoices/:id · GET .../:id/pdf · POST .../:id/void {reason}
                    PUT  /shops/:shopId/invoices/:id {items, discount, editReason, expectedRevision}  (edit; 409 if revision changed)
                    GET  /shops/:shopId/invoices/:id/revisions
Onboarding / KYC    POST /uploads/presign {purpose:'kyc_front'|'kyc_back'|'trade_license'|'tin'|'customer_id'} → signed PUT URL (size/type limited)
                    PUT  /me/kyc {docType, number, nameOnDoc, frontFileKey, backFileKey}
                    POST /shops {name, address, phone, documents?}  (requires the user's KYC submitted)
SMS wallet          GET  /shops/:shopId/sms/wallet (balance + entries) · GET /sms/packages
                    POST /shops/:shopId/sms/orders {packageCode} → open billing invoice (paid offline)
Payments            POST /shops/:shopId/payments · GET /shops/:shopId/payments · GET .../:id · GET .../:id/receipt
                    POST /shops/:shopId/payments/:id/refund
Adjustments         POST /shops/:shopId/customers/:cid/adjustments {type, amount, memo}  (owner/manager only)
Disputes (shop)     GET /shops/:shopId/disputes?status= · GET .../:id · POST .../:id/messages · POST .../:id/resolve {action:'adjust'|'reject', amount}
Reports             GET /shops/:shopId/reports/{sales?granularity=day|week|month, dues, top-debtors, products, product-dues, collections, overdue, dashboard}
Customer app        GET /me/shops (connected shops + balances) · GET /me/shops/:shopId/invoices · /invoices/:id · /payments · /ledger
                    POST /me/shops/:shopId/payments/intents
                    POST /me/disputes {invoiceId, itemId?, reason, claimed} · GET /me/disputes · POST /me/disputes/:id/{messages|withdraw}
                    GET /me/notifications · PATCH /me/notifications/:id/read · PATCH /me/notification-preferences
Webhooks            POST /webhooks/{bkash|sslcommerz|stripe} · POST /webhooks/sms/:provider (delivery reports)
```
OpenAPI is generated from Nest decorators, and the Angular clients are generated from it.

## 17. Security Architecture
- **AuthN**: short-lived access JWT (15 min, RS256/EdDSA, claims: sub, actorType, sid). Refresh token is opaque (30 days), stored hashed in `sessions`, **rotated on every use with reuse detection** (reuse → revoke the whole family). Web storage: refresh token in an httpOnly Secure SameSite=Strict cookie, access token in memory. Admins: separate signing key + mandatory TOTP.
- **Passwords**: argon2id. **OTP**: 6 digits, Redis TTL 5 minutes, max 5 attempts, rate limited per phone/IP/day (SMS-pumping protection), hashed at rest.
- **Roles/permissions**:

| Capability | Platform Admin | Owner | Manager | Staff | Customer |
|---|---|---|---|---|---|
| Manage shops/plans/platform | ✓ | – | – | – | – |
| Shop settings, members, billing | view | ✓ | – | – | – |
| Customers & products CRUD | – | ✓ | ✓ | create/view | – |
| Create invoice / record payment | – | ✓ | ✓ | ✓ | – |
| Edit / void invoice, adjustment | – | ✓ | ✓ | ✗ (owner can grant) | – |
| Buy SMS packages, manage staff logins | – | ✓ | – | – | – |
| Resolve disputes | – | ✓ | ✓ | – | – |
| Reports | aggregate only | ✓ | ✓ | today only | – |
| Own invoices/ledger, pay, dispute | – | – | – | – | ✓ (own links) |

  Roles per D7: **v1 enables only Owner**. Manager/Staff exist in the schema and the permission map, and the staff management UI (invite by phone, set role, enable/disable login, per-permission overrides) ships in v1.1. The owner can disable a member at any time; this revokes their session families immediately.
  Admins see aggregate data by default. Access to a shop's records requires a "support access" action that is audited.
- **Input**: global `ValidationPipe` (whitelist, forbidNonWhitelisted, transform). `express-mongo-sanitize`-style stripping of `$`/`.` keys. Mongoose `strictQuery`. Query operators are never built from user input.
- **Rate limiting**: Redis sliding window per IP + per user + per shop. Strict on auth/OTP.
- **Webhooks**: HMAC/signature verification, IP allowlist where the provider publishes one, replay protection (timestamp + unique eventId), plus a server-side verify call.
- **Data protection**: TLS 1.2+ everywhere, encryption at rest (Atlas/managed disk), field-level encryption (app-side AES-GCM via KMS) for gateway credentials and TOTP secrets. Phone numbers are **masked in logs**. Secrets live in a secret manager.
- **Audit**: every financial action is in the ledger (who/when). Every admin/settings action is in `audit_logs`.
- Other: Helmet, strict CORS per app origin, CSP on the SPAs, dependency scanning in CI, backups encrypted.

## 18. High-Traffic & Cost Strategy

**Capacity estimate** (sizing sanity check): 10k shops × 40 invoices/day ≈ 400k invoices/day ≈ **5/s average, ~50/s peak** (evening). Each invoice doc ~1.2 KB + ledger ~0.25 KB + indexes ≈ 2.5 KB → **~1 GB/day ≈ 365 GB/year**. 1k shops → ~36 GB/year. **A single replica set (M30–M50 class) handles this for years.**

**Sharding — only when one of these thresholds is hit**: working set (hot indexes + recent docs) > ~70% of RAM on the largest affordable tier · storage > ~2 TB · sustained writes > ~10k/s on the primary · backup/restore time > RTO. Plan for it now by making sure **every tenant query includes `shopId`**.
- **Shard key** for invoices/ledger/payments/notifications: `{shopId: 1, _id: 1}` (ranged). Queries are targeted (always by shop), a large shop splits across chunks via `_id`, and there are no scatter-gather queries. The alternative `{shopId:"hashed"}` spreads writes more evenly but can't split a whale shop → rejected. `users`, `shops`, `plans` stay unsharded (small, global unique constraints).
- Hot partitions: realistically none, because a shop writes at most a few docs/second.

**Scaling path**: MVP = 1 api instance (2 for HA) + 1 worker + Atlas M10/M20 replica set + small Redis + CloudAMQP small. Scale api replicas on CPU, workers on queue depth. Stateless API (no sessions in memory). Connection pool ~20–50 per instance (maxPoolSize). Reads for the customer app and reports can use `secondaryPreferred` with `readConcern majority`. Financial writes always hit the primary with `w:majority`.

**Caching (Redis)**: membership & shop settings (5 min), subscription status, product list per shop (busted on write), dashboard aggregates (60 s), templates. **Balances and ledger are never cached**; they are read from the primary or from `shop_customers.balance`.

**Storage cost controls**:
- Permanent: ledger, invoices, payments, disputes, subscriptions/billing (financial/legal).
- Archive (Atlas Online Archive / S3 Parquet after 24 months): invoices and ledger older than 2 years, still queryable via federation for the rare old-statement request.
- TTL delete: notifications 180 days, sessions, outbox 7 days, gateway_events 13 months (after export), audit_logs 2 years (after export to S3 Glacier).
- No stored derived totals beyond `balance` and `daily_stats` (both rebuildable). Short field names are **not** used (bad for readability); WiredTiger zstd compression gives ~3–5×.
- Bounded arrays everywhere (caps above). The 16 MB document limit is never approached (an invoice is <300 lines ≈ 60 KB max).

**Observability**: pino JSON logs with traceId → Loki/CloudWatch; OpenTelemetry traces; Prometheus metrics (p95 latency, txn retries, queue depth, DLQ size, SMS failures); Sentry for errors in both FE and BE; Atlas performance advisor + slow query log (>100 ms alert); uptime checks; RabbitMQ management + alerts on DLQ > 0.

## 19. AI/ML Data Architecture (Phase 7, prepared now)
- **Already captured by the operational design** (nothing extra stored): immutable invoice line snapshots (product × qty × price × time × customer), the ledger (every debit/credit with timestamps), payment allocations (which invoice was paid when → **days-to-pay labels**), disputes (data-quality signal), and daily_stats (time series).
- **Event stream**: the outbox events (`invoice.created`, `payment.recorded`, `invoice.voided`, `dispute.*`) carry versioned schemas. Phase 6: a consumer writes them to S3 as Parquet (partitioned by date/shop). This is the immutable event log for ML. No extra Mongo storage is needed.
- **Warehouse**: S3 + Athena/DuckDB (cheapest) or BigQuery/ClickHouse later. Nightly ELT builds a star schema: `fact_invoice_line`, `fact_payment`, `fact_ledger`, `dim_product`, `dim_customer` (pseudonymized `shopCustomerId`, no phone/email), `dim_shop`, `dim_date`. Heavy analytics **never runs on the OTLP primary**.
- **Valuable for ML & retention**: invoice lines + payments + allocations → keep **≥3 years** in the warehouse (seasonality: Eid, Ramadan, harvest cycles). Notifications/audit → not needed beyond aggregates. PII is excluded from the warehouse.
- Feature examples: customer recency/frequency/monetary, avg days-to-pay, % invoices paid late, current aging buckets, product unpaid ratio, day-of-week/seasonal demand.
- Multi-tenant ML: models are per-shop for forecasting, with cross-shop models trained only on pseudonymized and aggregated data (needs a ToS clause, question Q7).

## 20. Development Roadmap

| Phase | Scope | MVP? | Est. (1–2 devs) |
|---|---|---|---|
| **1 Foundation** | Nx monorepo, Nest skeleton, Mongo (replica set)/Redis/RabbitMQ via docker-compose, config, logging, tenant context + plugin, auth (phone/email + OTP + JWT rotation), object storage for scans, CI | ✓ | 3–4 wks |
| **2 Shop core** | owner onboarding wizard (KYC + shop profile + documents), shop_customers (+ optional ID, opening balance), products/categories/units, **invoice create / edit (revisions) / void + ledger + FIFO**, cash payments + receipts, adjustments, credit limits (warn/block), customer statement, daily dashboard, responsive shop web (bn/en) | ✓ | 6–7 wks |
| **3 Customer app** | customer registration + claim by verified phone, connected shops, invoices (with revision history)/ledger/payments views, stored in-app notifications, disputes (both sides) | ✓ | 3 wks |
| **4 Notifications + SMS wallet** | outbox → RabbitMQ, workers, D5 channel rules, 1 BTRC-licensed SMS provider + SES email, templates (bn/en), SMS packages + prepaid wallet + credit reservation, low-credit alerts, due reminders | ✓ | 3–4 wks |
| **5 SaaS admin** | admin app, KYC/shop verification queue, plans + trial→active→grace→suspend, manual "mark paid" for subscriptions and SMS packages, SMS package management, usage/MRR dashboards | ✓ | 3–4 wks |
| **5.1 (v1.1)** | Staff/Manager roles UI, bulk CSV import of opening balances, more reports | – | 2–3 wks |
| **6 Analytics & scale** | daily_stats rollups, full report set, caching, load tests (k6), OTel, archive/TTL jobs, warehouse export | partial | 3–4 wks |
| **6.5 Online payments** | PaymentProvider adapters (bKash, SSLCommerz), webhooks, gateway_events, reconciliation, online SMS package & subscription purchase, auto-renew | – | 4–5 wks |
| **7 AI/ML** | ELT, forecasting, credit-risk score, recommendations, anomaly detection | – | ongoing |

**MVP (v1) = Phases 1–5**, cash-only and owner-only: ≈ 4–5 months for 1–2 devs.

## 21. Complexity & Technical Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Ledger bugs / balance drift | Critical (trust) | Single LedgerService, txn + seq unique, property-based tests, nightly reconciliation, no direct balance writes |
| Tenant data leak | Critical | Layered enforcement + plugin that throws + cross-tenant test suite |
| Duplicate submissions on flaky mobile networks | High | Idempotency keys end-to-end |
| SMS cost blow-up / SMS pumping via OTP | High | Per-shop caps/prepaid, OTP rate limits, CAPTCHA after N attempts |
| BD gateway integration quirks (bKash sandbox, IPN reliability) | Medium | Adapter + sweeper + verify API; integrate after MVP |
| Stripe unavailable for BD merchants | Medium | SSLCommerz for cards; Stripe adapter dormant |
| Mongo transaction retries under contention | Low–Med | Per-customer contention only; retry helper; monitor `TransientTransactionError` rate |
| Customer claims a phone that isn't theirs | High | Claim only after OTP; shop phone change → re-verify; recycled-number handling (owner can unlink) |
| Over-engineering | Medium | Monolith, single replica set, no sharding/warehouse until thresholds |

## 22. Infrastructure Cost Recommendations (MVP → growth)
- **MVP (~≤500 shops)**: Atlas M10 (~$57/mo) or a self-managed 3-node replica set on small VPSs (cheaper, more ops work); 2 small containers (api+worker) on Fly.io/Render/DigitalOcean App Platform or a single VPS with Docker; Upstash/managed Redis small; CloudAMQP "Little Lemur/Tiger" or self-hosted RabbitMQ; SPAs on Cloudflare Pages (free). **≈ $80–150/mo.**
- **Growth (~10k shops)**: Atlas M30 + Online Archive, 3–6 api pods + 2–4 workers (k8s or ECS), Redis 1–2 GB, CloudAMQP dedicated. ≈ $600–1,200/mo, which 500 BDT × 10k shops comfortably covers.
- Cost levers: TTL/archive aggressively, rollups instead of live aggregations, cache dashboards, SMS only for invoice/payment/reminder (not every balance change), Bangla SMS length optimization (segments double the cost), and pass SMS cost through to shops.

---

## Still open (non-blocking, defaults in brackets)
- Q7 Use anonymised cross-shop data for ML/benchmarks? [Default: no until the ToS covers it. Per-shop analytics only.]
- Q10 Discounts/VAT? [Default: optional discount, no VAT. See A10.]
- Q11 Can a shop use the app while KYC is pending? [Default: yes during the trial. See A11.]
- Q12 Do SMS packages expire? [Default: `validityDays` is configurable per package; null = never.]
- Q13 Can the owner edit an invoice that the customer has an open dispute on? [Default: yes. The edit is linked to the dispute and can resolve it.]

## Verification (once implementation starts)
- Unit + property-based tests on LedgerService (random sequences of invoices, payments and voids → Σ ledger == balance, FIFO invariants).
- Concurrency test: 50 parallel payments/invoices on one customer → no lost updates, gapless seq.
- Cross-tenant e2e suite against every endpoint.
- Idempotency test: replaying the same key returns the identical response with no second ledger entry.
- k6 load test at 10× the expected peak; check p95 < 300 ms on invoice create.
- Run the reconciliation job on seeded data, including an injected drift to make sure it is detected.
- Local stack: `docker compose up` (mongo replica set, redis, rabbitmq, mailhog) + `nx serve api|worker|shop-web`.
