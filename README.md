# Halkhata

Halkhata is a digital due book (*baki khata*) for shops in Bangladesh. Shop owners record credit sales and cash payments. Customers can see what they owe at every shop they buy from and can dispute wrong entries. The platform owner runs it as a subscription service.

It is a **multi-tenant SaaS**: many shops share one system, and each shop sees only its own data.

> **Status:** Backend for Phases 1–2 is done: auth, KYC, shops, customers, products, invoices (create / edit with revisions / void), the ledger, FIFO cash payments, adjustments, opening balances, credit limits and the daily dashboard. Next: the shop web app (Angular). Commands marked 🚧 are not built yet.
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

---

## 1. The three applications

| App | Who uses it | What it does |
|---|---|---|
| **Admin** (`admin-web`) | The platform owner | Manages shops, KYC checks, subscriptions, SMS packages, usage |
| **Shop** (`shop-web`) | Shop owners (staff later) | Customers, products, invoices, cash payments, dues, reports |
| **Customer** (`customer-web`) | Shoppers | Dues per shop, invoice history, disputes, notifications |

All three call **one backend API** (`api`). Slow work such as sending SMS/email and updating reports runs in a separate **worker** process, fed by RabbitMQ.

```
Admin / Shop / Customer (Angular)  →  api (NestJS)  →  MongoDB
                                         │  outbox
                                         ▼
                                     RabbitMQ  →  worker  →  SMS / Email / reports
```

## 2. Tech stack

| Layer | Technology |
|---|---|
| Monorepo | **npm workspaces** (one repo, several apps + shared libraries). Nx is not used: Windows Smart App Control blocks its native binary |
| Frontend | **Angular** (standalone components, signals, OnPush, lazy routes), responsive and mobile-first |
| Backend | **NestJS** + TypeScript (strict), REST under `/v1` |
| Database | **MongoDB 8** (replica set, needed for transactions) via Mongoose |
| Cache / rate limits / OTP | **Redis 7** |
| Queue | **RabbitMQ 3.13** |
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
| MongoDB | `localhost:27017` | database **`Halkhata`**, replica set `rs0` (created automatically on first start) |
| Redis | `localhost:6379` | |
| RabbitMQ | `localhost:5673` | management UI http://localhost:15673, login **guest / guest** |
| MailHog | SMTP `localhost:1025` | inbox UI http://localhost:8025 |

> RabbitMQ is mapped to host port **5673** (not the default 5672) so it doesn't clash with other RabbitMQ containers on the same machine. Halkhata's containers are all named `halkhata-*`. Do not stop or change containers from other projects.

### Step 2: Configure the environment
```bash
cp .env.example .env
```
Then fill in at least `JWT_ACCESS_SECRET` and `FIELD_ENCRYPTION_KEY`. To generate a key:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```
**Never commit `.env`.** It is git-ignored.

### Step 3: Install and run
```bash
npm install
npm run start:api           # builds libs/shared, then runs the API with auto-reload → http://localhost:3000/v1
curl http://localhost:3000/v1/health   # {"status":"ok","mongo":"up","redis":"up"}
```
Coming in later phases 🚧: `worker`, `shop-web` (:4200), `customer-web` (:4201), `admin-web` (:4202).

> If `npm install` hangs on Windows, try `npm install --ignore-scripts`. None of the current packages need install scripts.
In development, OTP codes are **printed in the api log** instead of sent by SMS, and emails appear in MailHog.

### Stopping
```bash
docker compose stop          # keep data
docker compose down -v       # ⚠ delete all local data (fresh start)
```

## 4. Repository layout

```
apps/
  api/                       NestJS HTTP API
    src/main.ts              bootstrap + global HTTP setup (helmet, CORS, validation, errors)
    src/config/              environment validation (zod). The app refuses to start on bad config
    src/common/              request context, errors (RFC 7807), crypto (argon2id, AES-GCM)
    src/database/            Mongo connection, tenant plugin, transaction helper
    src/redis/               Redis client
    src/modules/             one folder per business area
      auth/                  OTP, register, login, refresh rotation, global auth guard
      users/                 profile, KYC (/me)
      shops/                 shops, members, ShopAccessGuard (tenant gate)
      customers/             shop customers, opening balance, search, credit limit
      catalog/               products (price history), categories, units
      finance/               invoices, ledger, FIFO allocation, payments, adjustments, reconciliation
      reports/               daily dashboard
      platform/              idempotency keys, transactional outbox
      health/                /v1/health
      (next: disputes, notifications, billing, admin…)
  api/test/                  integration tests (run against Halkhata_e2e database)
  worker/ 🚧                 RabbitMQ consumers (notifications, reports)
  admin-web/ shop-web/ customer-web/ 🚧   Angular apps
libs/
  shared/                    code used by BOTH frontend and backend
    src/money.ts             poisha + milli-unit quantity math, BDT formatting
    src/contact.ts           BD phone normalisation (+8801…), masking
    src/roles.ts             shop roles and permissions
docs/
  ARCHITECTURE.md   the approved system design. Keep it updated when the design changes.
docker-compose.yml  local MongoDB, Redis, RabbitMQ, MailHog
```

**Module boundaries:** a backend module only uses another module through that module's exported service, or by listening to its events. It never imports another module's Mongoose models. Code review enforces this.

## 5. Rules you must not break

These protect customer money and shop privacy. A pull request that breaks any of them is rejected.

### 5.1 Tenant isolation (shop data stays in its shop)
- Every shop-owned document has a **`shopId`**, and **every query filters by it**.
- Shop endpoints live under `/v1/shops/:shopId/...`. The `ShopMemberGuard` checks that the user belongs to that shop.
- Use the tenant repository base class; never write raw queries for shop data. A Mongoose plugin **throws an error** if a query on a shop collection has no `shopId`.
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
- API requests **never wait** for SMS/email. Write an **outbox event** in the same transaction; the worker sends the message.
- Workers must be **idempotent**, because a message may be delivered twice.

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
- One folder per feature: `*.module.ts`, `*.controller.ts`, `*.service.ts`, `*.schema.ts`, `dto/`.
- **Controllers are thin**: validate, authorise, call a service, return. Business logic lives in services.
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
| Unit (one package) | | `npm test -w @halkhata/api` |
| Type-check | | `npm run typecheck` |
| Integration | API + real MongoDB (transactions); needs `docker compose up -d` | `npm run test:e2e -w @halkhata/api` |
| End-to-end 🚧 | full user flows in the browser | |

Must-have tests for financial code:
- Ledger **balance always equals the sum of its entries**, including after invoices, payments, edits and voids.
- **Concurrency**: many payments/invoices at once on the same customer → no lost updates, no gaps in `seq`.
- **Idempotency**: the same `Idempotency-Key` twice → exactly one record.
- **Tenant isolation**: calling an endpoint with another shop's IDs → 404.

## 9. Adding a new feature: checklist

- [ ] Read the related section of `docs/ARCHITECTURE.md`.
- [ ] Shared request/response types in `libs/shared/contracts`.
- [ ] Schema has `shopId` (if shop data), the needed indexes, and bounded arrays.
- [ ] Endpoint is under the correct route group (`/admin`, `/shops/:shopId`, `/me`) with the correct guard and role.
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
| Didn't receive an OTP | In development, look in the api terminal log |
| Didn't receive an email | Open MailHog at http://localhost:8025 |

## 11. API quick reference (v1)

All shop routes need `Authorization: Bearer <accessToken>`. Money is integer **poisha** (`76000` = ৳760.00). Requests marked 💰 need an `Idempotency-Key` header (new UUID per submit).

| Area | Endpoints |
|---|---|
| Auth | `POST /v1/auth/otp/request` · `/register` · `/login` · `/refresh` · `/logout` · `/password/reset` |
| Me | `GET /v1/me` · `PATCH /v1/me/profile` · `PUT /v1/me/kyc` |
| Shops | `POST /v1/shops` · `GET /v1/shops` · `GET/PATCH /v1/shops/:shopId` |
| Customers | 💰`POST /customers` (with optional `openingBalance`) · `GET /customers?q=&hasDue=&sort=name\|balance\|recent` · `GET /customers/lookup?phone=` · `GET/PATCH /customers/:id` · `POST /customers/:id/status` |
| Statement | `GET /customers/:id/ledger` · 💰`POST /customers/:id/adjustments` · `GET /customers/:id/reconcile` |
| Products | `POST/GET /products` · `GET/PATCH/DELETE /products/:id` · `POST /products/:id/restore` · `GET/POST/PATCH/DELETE /categories` · `GET /v1/units` |
| Invoices | 💰`POST /invoices` · `GET /invoices?customerId=&paymentStatus=&from=&to=` · `GET /invoices/:id` · `PUT /invoices/:id` (edit, needs `expectedRevision`) · `GET /invoices/:id/revisions` · `POST /invoices/:id/void` |
| Payments | 💰`POST /payments` (cash) · `GET /payments` · `GET /payments/:id` · `POST /payments/:id/void` |
| Reports | `GET /reports/dashboard` |

(Paths after "Shops" are relative to `/v1/shops/:shopId`.) Lists return `{ data, page: { nextCursor, limit } }`; pass `cursor` to get the next page.
