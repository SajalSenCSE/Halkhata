# Halkhata

Halkhata is a digital due book (*baki khata*) for shops in Bangladesh. Shop owners record credit sales and cash payments. Customers can see what they owe at every shop they buy from and can dispute wrong entries. The platform owner runs it as a subscription service.

It is a **multi-tenant SaaS**: many shops share one system, and each shop sees only its own data.

> **Status:** The backend for Phases 1–2 is done. It is split into **four services** (gateway, shop, customer, admin), each with its own port and database. Built so far: auth, KYC, shops, customers, products, invoices (create / edit with revisions / void), the ledger, FIFO cash payments, adjustments, opening balances, credit limits, the daily dashboard, customer account linking, the customer "my dues" API and the admin KYC/shop API. Next: the shop web app (Angular). Commands marked 🚧 are not built yet.
> The full design (data model, workflows, security, roadmap) is in **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**. Read it before changing anything in the database or financial code.

---

## Contents
1. [The three applications](#1-the-three-applications)
2. [Tech stack](#2-tech-stack)
3. [Getting started](#3-getting-started)
4. [Repository layout](#4-repository-layout)
5. [Rules you must not break](#5-rules-you-must-not-break)
6. [Coding conventions](#6-coding-conventions)
7. [Git workflow](#7-git-workflow)
8. [Testing](#8-testing)
9. [Adding a new feature: checklist](#9-adding-a-new-feature-checklist)
10. [Troubleshooting](#10-troubleshooting)
11. [API quick reference](#11-api-quick-reference-v1)

---

## 1. The three applications

| App | Who uses it | What it does |
|---|---|---|
| **Admin** (`admin-web`) | The platform owner | Manages shops, KYC checks, subscriptions, SMS packages, usage |
| **Shop** (`shop-web`) | Shop owners (staff later) | Customers, products, invoices, cash payments, dues, reports |
| **Customer** (`customer-web`) | Shoppers | Dues per shop, invoice history, disputes, notifications |

All three call **one address: the gateway** (`:3000`). It handles every login and forwards everything else to the service that owns it:

| Service | Port | Database | Owns |
|---|---|---|---|
| **gateway** | 3000 | `Halkhata_gateway` | users, sessions, OTP, KYC, platform-admin logins. Issues the JWTs; routes all other requests |
| **shop-service** | 3001 | `Halkhata_shop` | shops, members, shop customers, products, invoices, ledger, payments, reports |
| **customer-service** | 3002 | `Halkhata_customer` | the customer app API (`/v1/me/accounts`). Disputes and the notification inbox will live here (Phase 3) |
| **admin-service** | 3003 | `Halkhata_admin` | the platform admin API (`/v1/admin/*`), plus an audit log of every admin action |

```
Admin / Shop / Customer (Angular)
              │  HTTPS, one origin
              ▼
        gateway :3000 ── logins, /v1/me profile + KYC
         │  forwards by path
         ├── /v1/shops/**, /v1/units   →  shop-service :3001
         ├── /v1/me/accounts/**        →  customer-service :3002
         └── /v1/admin/** (not /auth)  →  admin-service :3003

Services call each other in two ways:
  • HTTP  /internal/*  (needs the x-service-token header)   e.g. shop-service → gateway: "has this user done KYC?"
  • RabbitMQ events via a transactional outbox              e.g. gateway.user.registered → shop-service links customers
```

**Each service:**
- has its **own database and its own schemas**. No service reads another service's database; it calls that service's `/internal` API or listens to its events.
- **verifies the gateway's JWT itself** (a shared signing secret), so it stays protected even if someone reaches it directly.
- follows the **repository pattern**: `controllers` (HTTP only) → `services` (business rules) → `repositories` (all database access) → `schemas`.

## 2. Tech stack

| Layer | Technology |
|---|---|
| Monorepo | **npm workspaces** (one repo, several apps + shared libraries). Nx is not used: Windows Smart App Control blocks its native binary |
| Frontend | **Angular** (standalone components, signals, OnPush, lazy routes), responsive and mobile-first |
| Backend | **NestJS** + TypeScript (strict), REST under `/v1`, four services behind a gateway (`http-proxy-middleware`) |
| Database | **MongoDB 8** (replica set, needed for transactions) via Mongoose |
| Cache / rate limits / OTP | **Redis 7** |
| Events between services | **RabbitMQ 3.13** (topic exchange `halkhata.events`, a dead-letter queue per consumer) |
| Local email | **MailHog** (catches all emails, nothing is really sent) |

## 3. Getting started

### Prerequisites
- **Node.js 24** and **npm 11**
- **Docker Desktop** (running)
- **Git**

### Step 1: Start the local services
```bash
docker compose up -d
docker compose ps        # every service should show "Up"; mongo should show "(healthy)"
```

| Service | Host address | Notes |
|---|---|---|
| MongoDB | `localhost:27017` | one database per service (`Halkhata_gateway`, `Halkhata_shop`, …), replica set `rs0` (created automatically on first start) |
| Redis | `localhost:6379` | |
| RabbitMQ | `localhost:5673` | management UI http://localhost:15673, login **guest / guest** |
| MailHog | SMTP `localhost:1025` | inbox UI http://localhost:8025 |

> RabbitMQ is mapped to host port **5673** (not the default 5672) so it doesn't clash with other RabbitMQ containers on the same machine. Halkhata's containers are all named `halkhata-*`. Do not stop or change containers from other projects.

### Step 2: Configure the environment
```bash
cp .env.example .env
```
Then fill in at least `JWT_ACCESS_SECRET`, `INTERNAL_SERVICE_TOKEN` and `FIELD_ENCRYPTION_KEY`. All four services read the same `.env` in development. To generate a key:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```
**Never commit `.env`.** It is git-ignored.

### Step 3: Install and run
```bash
npm install
npm run dev                 # builds the libs, then starts all 4 services with auto-reload (colour-coded logs)
curl http://localhost:3000/v1/health
# {"status":"ok","service":"gateway",...,"services":{"shopService":"up","customerService":"up","adminService":"up"}}
```
**API docs (Swagger, development only):** http://localhost:3000/docs. Use the dropdown at the top right to switch between Gateway / Shop / Customer / Admin. "Try it out" sends requests through the gateway: log in with `/v1/auth/login`, copy `accessToken`, press **Authorize** and paste it (admin APIs need a token from `/v1/admin/auth/login`). Each service also serves its own docs at `:3001/docs`, `:3002/docs` and `:3003/docs`; the JSON is at `/docs-json`. Docs are switched off when `NODE_ENV=production`.

One service only: `npm run start:gateway` · `start:shop` · `start:customer` · `start:admin` (run `npm run build:libs` first).

Create a platform admin (there is no public admin sign-up):
```bash
npm run create-admin -w @halkhata/gateway -- admin@example.com "a-long-password" "Your Name"
```
Coming in later phases 🚧: `shop-web` (:4200), `customer-web` (:4201), `admin-web` (:4202).

> If `npm install` hangs on Windows, try `npm install --ignore-scripts`. None of the current packages need install scripts.
In development, OTP codes are **printed in the gateway log** instead of sent by SMS, and emails appear in MailHog.

### Stopping
```bash
docker compose stop          # keep data
docker compose down -v       # ⚠ delete all local data (fresh start)
```

## 4. Repository layout

```
apps/
  gateway/                   :3000  logins + routing
    src/main.ts              order matters: request id → proxy → body parser
    src/modules/auth/        OTP, register, login, refresh rotation (hk_rt cookie)
    src/modules/admin-auth/  platform-admin login (hk_admin_rt cookie)
    src/modules/users/       /v1/me profile + KYC
    src/modules/internal/    /internal/users/* for other services
    src/modules/proxy/       routing table (routes.ts) + proxy middleware
    src/scripts/create-admin.ts
  shop-service/              :3001  everything a shop owner does
    src/clients/             GatewayClient (calls the gateway's /internal API)
    src/modules/shops/ customers/ catalog/ finance/ reports/ platform/
    src/modules/events/      outbox relay + gateway.user.registered consumer
    src/modules/internal/    /internal/* for customer-service and admin-service
    test/                    integration tests (Halkhata_shop_e2e database)
  customer-service/          :3002  customer app API
  admin-service/             :3003  platform admin API + admin audit log
libs/
  shared/                    code used by BOTH frontend and backend
    src/money.ts             poisha + milli-unit quantity math, BDT formatting
    src/contact.ts           BD phone normalisation (+8801…), masking
    src/roles.ts             shop roles and permissions
    src/events.ts            event names and payload types exchanged between services
  server-core/               backend plumbing shared by every service (NO business logic)
    src/http/                app setup, RFC 7807 errors, pagination, InternalHttpClient
    src/auth/                JwtAuthGuard, @Public, @Actors, InternalServiceGuard
    src/database/            DB connection, tenant plugin, transactions, outbox schema
    src/messaging/           RabbitMQ service, OutboxRelay
    src/config/ logging/ crypto.ts
docs/
  ARCHITECTURE.md   the approved system design. Keep it updated when the design changes.
docker-compose.yml  local MongoDB, Redis, RabbitMQ, MailHog
```

Inside a service every feature has the same shape:

```
modules/<feature>/
  schemas/        Mongoose schemas owned by this service
  repositories/   the ONLY classes that touch a Mongoose model (queries, updates, aggregations)
  services/       business rules; call repositories, other services' clients, the outbox
  controllers/    HTTP: validate DTOs, check permissions, call a service
  dto.ts          request validation
  views.ts        response shapes
```

**Boundaries:** a service never imports another service's code or reads its database. It uses that service's `/internal` API (through a client class in `src/clients/`) or reacts to its events. Inside a service, a service class never injects a Mongoose model; it uses repositories.

## 5. Rules you must not break

These protect customer money and shop privacy. A pull request that breaks any of them is rejected.

### 5.1 Tenant isolation (shop data stays in its shop)
- Every shop-owned document has a **`shopId`**, and **every query filters by it**.
- Shop endpoints live under `/v1/shops/:shopId/...`. The `ShopAccessGuard` checks that the user belongs to that shop.
- Shop data is read and written only through repositories, which always pass `shopId`. A Mongoose plugin **throws an error** if a query on a shop collection has no `shopId`. Cross-shop reads (e.g. "all accounts of this customer") must opt out explicitly with `crossTenant: true`, inside a repository.
- Never trust IDs sent by the client on their own. Always look them up **together with `shopId`**.
- If a record belongs to another shop, return **404**, not 403.

### 5.2 Money and the ledger
- Money is stored as an **integer number of poisha** (1 BDT = 100 poisha). **Never use floating-point numbers for money.** Use `libs/shared/src/money.ts`.
- Quantities are integer **milli-units** (0.25 kg = 250), so fractions stay exact.
- `ledger_entries` is the **source of truth** and is **append-only**: never update or delete an entry. To correct something, post a new entry (`INVOICE_EDIT`, `VOID`, `ADJUSTMENT_*`).
- Only the **ledger module** may change a customer's balance, and it always does so **in the same MongoDB transaction** as the ledger entry.
- Totals are **calculated on the server**. Totals sent by the client are ignored.
- Payments are allocated **FIFO** (oldest unpaid invoice first).
- Editing an invoice saves the old version in `invoice_revisions`, posts only the difference to the ledger, and notifies the customer.

### 5.3 Idempotency (no double charges)
- Every request that creates money records (invoices, payments, adjustments) must send an **`Idempotency-Key`** header (a new UUID per form submit). Repeating the same key returns the first result and never creates a second record.

### 5.4 Time
- Store all timestamps in **UTC**. The **server** sets invoice and payment times; client clocks are never used.
- "Today", "this month" and other report boundaries use **Asia/Dhaka** time.

### 5.5 Notifications and slow work
- API requests **never wait** for SMS/email. Write an **outbox event** in the same transaction; a relay publishes it to RabbitMQ and a consumer does the work.
- Consumers must be **idempotent**, because a message may be delivered twice. A consumer that throws sends the message to `<queue>.dlq`.

### 5.7 Service boundaries
- One database per service. **Never** connect to another service's database, not even to read.
- `/internal/*` routes are for services only: they need the `x-service-token` header and the gateway never forwards them. The gateway also strips that header from every forwarded request.
- Every service verifies the JWT on every request. Use `@Actors('admin')` for admin-only controllers; the default is user tokens only.
- Event names and payloads live in `libs/shared/src/events.ts`. Changing a payload is a contract change: add fields, don't rename or remove them.

### 5.6 Personal and sensitive data
- NID/birth-certificate numbers are **encrypted** (store `numberEnc` + `last4`). Document scans go to private object storage, **never** into MongoDB.
- **Never log** passwords, tokens, OTPs, NID numbers or full phone numbers (mask them: `01712****78`).
- Secrets come from environment variables only.

## 6. Coding conventions

### General
- **TypeScript `strict`** everywhere. No `any` (use `unknown` and narrow it).
- Keep functions small and single-purpose. Choose clear names over comments, and write comments that explain **why**, not what.
- Follow **SOLID** and **DRY**, but don't create an abstraction until it has a second real user (**YAGNI**).
- Formatting comes from **Prettier**: run `npm run format` before committing. `npm run typecheck` must pass.
- File names use `kebab-case` (`invoice.service.ts`), classes use `PascalCase`, variables and functions use `camelCase`, constants use `UPPER_SNAKE_CASE`.

### Backend (NestJS)
- One folder per feature with `schemas/ repositories/ services/ controllers/` (see §4).
- **Controllers are thin**: validate, authorise, call a service, return. Business logic lives in services. **Database access lives in repositories.**
- Document endpoints for Swagger: `@ApiTags` on every controller, `@ApiIdempotencyKey()` on money-creating endpoints, `@ApiExcludeController()` on `/internal` controllers. DTO fields are picked up automatically (Nest Swagger plugin, files named `dto.ts`); a `/** comment */` on a DTO field becomes its description.
- Calls to other services go through a client class extending `InternalHttpClient` (adds the service token and request id, applies a 5 s timeout, turns outages into a 503).
- Validate every input with DTOs (global `ValidationPipe` with `whitelist` + `forbidNonWhitelisted`).
- Errors use a consistent shape (RFC 7807): `{ type, title, status, code, detail, errors[], traceId }`. Throw domain errors with a stable `code` such as `CREDIT_LIMIT_EXCEEDED`.
- Lists use **cursor pagination** (`?cursor=&limit=`, max 100). Never use `skip` on large collections.
- Add an index only for a real query pattern, and document it in the schema file and in ARCHITECTURE.md.
- Embedded arrays must have a **maximum size** (enforced in the schema).

### Frontend (Angular)
- **Standalone components** only, `ChangeDetectionStrategy.OnPush` always.
- **Signals** for state (`signal`, `computed`). RxJS only at the edges (HTTP, streams); convert with `toSignal`.
- Each feature is **lazy-loaded** (`loadChildren` / `loadComponent`).
- Smart components (feature pages) load data; dumb components (`libs/web/ui`) take `input()`s and emit `output()`s.
- **Mobile-first** layouts: test at 360 px width first.
- No hard-coded text: every label goes through i18n (**Bangla + English**).
- Show money with the shared money pipe; never format poisha by hand.

## 7. Git workflow

- `main` is always deployable. **Never commit directly to `main`.**
- Create a branch per change: `feat/invoice-edit`, `fix/ledger-rounding`, `chore/upgrade-nx`.
- Commit messages follow **[Conventional Commits](https://www.conventionalcommits.org/)**:
  ```
  feat(sales): allow owner to edit invoice with revision history
  fix(ledger): round line totals half-up to whole poisha
  docs: explain FIFO allocation in README
  ```
  Types: `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `chore`, `ci`.
- Open a **pull request**. It needs at least one review and green CI (lint, type-check, tests, build).
- Keep PRs small and focused, roughly under 400 changed lines where possible.
- Database changes (new collection, field or index) must update **docs/ARCHITECTURE.md** in the same PR.

## 8. Testing

| Kind | What | Command 🚧 |
|---|---|---|
| Unit (all) | services, money math, tenant plugin, crypto | `npm test` |
| Unit (one package) | | `npm test -w @halkhata/gateway` |
| Type-check | | `npm run typecheck` |
| Integration | shop-service + real MongoDB (transactions); signs the gateway JWT and stubs the gateway client; needs `docker compose up -d` | `npm run test:e2e` |
| End-to-end 🚧 | full user flows in the browser | |

Must-have tests for financial code:
- Ledger **balance always equals the sum of its entries**, including after invoices, payments, edits and voids.
- **Concurrency**: many payments/invoices at once on the same customer → no lost updates, no gaps in `seq`.
- **Idempotency**: the same `Idempotency-Key` twice → exactly one record.
- **Tenant isolation**: calling an endpoint with another shop's IDs → 404.

## 9. Adding a new feature: checklist

- [ ] Read the related section of `docs/ARCHITECTURE.md`.
- [ ] Decide which **service owns** the data. Put the schema, repository, service and controller there.
- [ ] Need another service's data? Add an `/internal` endpoint there plus a client method here, or consume its event. Never read its database.
- [ ] Shared request/response types in `libs/shared/contracts`.
- [ ] Schema has `shopId` (if shop data), the needed indexes, and bounded arrays.
- [ ] Endpoint is under the correct route group (`/admin`, `/shops/:shopId`, `/me`) with the correct guard and role. A new public path prefix also needs a line in the gateway's `proxy/routes.ts` (and its test).
- [ ] Money uses poisha integers; money changes go through the ledger service.
- [ ] Money-creating endpoints require `Idempotency-Key`.
- [ ] Side effects (notifications, reports) go through an outbox event.
- [ ] Tests, including a cross-tenant test.
- [ ] UI text in Bangla + English; layout checked at mobile width.
- [ ] `docs/ARCHITECTURE.md` updated if the design changed.

## 10. Troubleshooting

| Problem | Fix |
|---|---|
| `Transaction numbers are only allowed on a replica set` | The connection string must include `?replicaSet=rs0&directConnection=true`, and mongo must show `(healthy)` in `docker compose ps` |
| `port is already allocated` | Another container uses that port. Change only the **left** (host) side of the mapping in `docker-compose.yml` and update `.env`. Don't stop other projects' containers |
| Docker commands fail with `dockerDesktopLinuxEngine` | Docker Desktop isn't running. Start it and wait until the engine is up |
| Didn't receive an OTP | In development, look in the gateway log (`[DEV ONLY] OTP for …`) |
| `503 UPSTREAM_UNAVAILABLE` | The service behind that path isn't running. `GET /v1/health` shows which one |
| `401 SERVICE_TOKEN_INVALID` between services | `INTERNAL_SERVICE_TOKEN` differs between services; they must share one value |
| A consumer never receives events | Check the queue in the RabbitMQ UI (http://localhost:15673). Failed messages are in `<queue>.dlq` |
| Didn't receive an email | Open MailHog at http://localhost:8025 |

## 11. API quick reference (v1)

Everything goes to the gateway at `http://localhost:3000`. All routes except auth need `Authorization: Bearer <accessToken>`. Money is integer **poisha** (`76000` = ৳760.00). Requests marked 💰 need an `Idempotency-Key` header (new UUID per submit).

| Area | Endpoints |
|---|---|
| Auth | `POST /v1/auth/otp/request` · `/register` · `/login` · `/refresh` · `/logout` · `/password/reset` |
| Me (gateway) | `GET /v1/me` · `PATCH /v1/me/profile` · `PUT /v1/me/kyc` |
| My dues (customer-service) | `GET /v1/me/accounts` · `GET /v1/me/accounts/:id/invoices` · `GET /v1/me/accounts/:id/invoices/:invoiceId` · `GET /v1/me/accounts/:id/ledger` |
| Admin auth (gateway) | `POST /v1/admin/auth/login` · `/refresh` · `/logout` |
| Admin (admin-service, admin token) | `GET /v1/admin/dashboard` · `GET /v1/admin/kyc?status=` · `GET /v1/admin/kyc/:userId` · `POST /v1/admin/kyc/:userId/verify` · `POST …/reject` · `GET /v1/admin/shops?status=&q=` · `GET /v1/admin/shops/:id` · `POST /v1/admin/shops/:id/verification/verify` · `…/reject` · `POST /v1/admin/shops/:id/activate` · `/suspend` · `/deactivate` · `GET /v1/admin/audit-logs` |
| Shops (shop-service) | `POST /v1/shops` · `GET /v1/shops` · `GET/PATCH /v1/shops/:shopId` |
| Customers | 💰`POST /customers` (with optional `openingBalance`) · `GET /customers?q=&hasDue=&sort=name\|balance\|recent` · `GET /customers/lookup?phone=` · `GET/PATCH /customers/:id` · `POST /customers/:id/status` |
| Statement | `GET /customers/:id/ledger` · 💰`POST /customers/:id/adjustments` · `GET /customers/:id/reconcile` |
| Products | `POST/GET /products` · `GET/PATCH/DELETE /products/:id` · `POST /products/:id/restore` · `GET/POST/PATCH/DELETE /categories` · `GET /v1/units` |
| Invoices | 💰`POST /invoices` · `GET /invoices?customerId=&paymentStatus=&from=&to=` · `GET /invoices/:id` · `PUT /invoices/:id` (edit, needs `expectedRevision`) · `GET /invoices/:id/revisions` · `POST /invoices/:id/void` |
| Payments | 💰`POST /payments` (cash) · `GET /payments` · `GET /payments/:id` · `POST /payments/:id/void` |
| Reports | `GET /reports/dashboard` |

(Paths after "Shops" are relative to `/v1/shops/:shopId`.) Lists return `{ data, page: { nextCursor, limit } }`; pass `cursor` to get the next page.
