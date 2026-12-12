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
import { GatewayClient } from './clients/gateway.client';
import { loadShopEnv } from './config/env';
// catalog
import { CategoriesController, ProductsController, UnitsController } from './modules/catalog/controllers/catalog.controllers';
import { ProductRepository } from './modules/catalog/repositories/product.repository';
import { Product, ProductSchema } from './modules/catalog/schemas/product.schema';
import { CategoriesService } from './modules/catalog/services/categories.service';
import { ProductsService } from './modules/catalog/services/products.service';
// customers
import { CustomersController } from './modules/customers/controllers/customers.controller';
import { CustomerRepository } from './modules/customers/repositories/customer.repository';
import { ShopCustomer, ShopCustomerSchema } from './modules/customers/schemas/shop-customer.schema';
import { CustomersService } from './modules/customers/services/customers.service';
// events
import { OutboxRepository, ShopOutboxRelay } from './modules/events/shop-outbox';
import { UserRegisteredConsumer } from './modules/events/user-registered.consumer';
// finance
import { AccountsController, InvoicesController, PaymentsController } from './modules/finance/controllers/finance.controllers';
import { InvoiceRevisionRepository } from './modules/finance/repositories/invoice-revision.repository';
import { InvoiceRepository } from './modules/finance/repositories/invoice.repository';
import { LedgerEntryRepository } from './modules/finance/repositories/ledger-entry.repository';
import { PaymentRepository } from './modules/finance/repositories/payment.repository';
import { InvoiceRevision, InvoiceRevisionSchema } from './modules/finance/schemas/invoice-revision.schema';
import { Invoice, InvoiceSchema } from './modules/finance/schemas/invoice.schema';
import { LedgerEntry, LedgerEntrySchema } from './modules/finance/schemas/ledger-entry.schema';
import { Payment, PaymentSchema } from './modules/finance/schemas/payment.schema';
import { AccountsService } from './modules/finance/services/accounts.service';
import { AllocationService } from './modules/finance/services/allocation.service';
import { InvoicesService } from './modules/finance/services/invoices.service';
import { LedgerService } from './modules/finance/services/ledger.service';
import { NumberingService } from './modules/finance/services/numbering.service';
import { PaymentsService } from './modules/finance/services/payments.service';
import { ReconciliationService } from './modules/finance/services/reconciliation.service';
// health + internal API
import { HealthController } from './modules/health/health.controller';
import { InternalCustomerAccountsController } from './modules/internal/controllers/internal-customer-accounts.controller';
import { InternalShopsController } from './modules/internal/controllers/internal-shops.controller';
import { AdminShopsService } from './modules/internal/services/admin-shops.service';
import { CustomerAccountsService } from './modules/internal/services/customer-accounts.service';
// platform
import { IdempotencyRepository } from './modules/platform/repositories/idempotency.repository';
import { IdempotencyRecord, IdempotencyRecordSchema } from './modules/platform/schemas/idempotency.schema';
import { IdempotencyService } from './modules/platform/services/idempotency.service';
// reports
import { ReportsController } from './modules/reports/controllers/reports.controller';
import { ReportsService } from './modules/reports/services/reports.service';
// shops
import { ShopsController } from './modules/shops/controllers/shops.controller';
import { ShopAccessGuard } from './modules/shops/guards/shop-access.guard';
import { ShopMemberRepository } from './modules/shops/repositories/shop-member.repository';
import { ShopRepository } from './modules/shops/repositories/shop.repository';
import { ShopMember, ShopMemberSchema } from './modules/shops/schemas/shop-member.schema';
import { Shop, ShopSchema } from './modules/shops/schemas/shop.schema';
import { ShopsService } from './modules/shops/services/shops.service';

const env = loadShopEnv();

/** Schemas owned by shop-service. No other service reads this database directly. */
const schemas = MongooseModule.forFeature([
  { name: Shop.name, schema: ShopSchema },
  { name: ShopMember.name, schema: ShopMemberSchema },
  { name: ShopCustomer.name, schema: ShopCustomerSchema },
  { name: Product.name, schema: ProductSchema },
  { name: Invoice.name, schema: InvoiceSchema },
  { name: InvoiceRevision.name, schema: InvoiceRevisionSchema },
  { name: LedgerEntry.name, schema: LedgerEntrySchema },
  { name: Payment.name, schema: PaymentSchema },
  { name: IdempotencyRecord.name, schema: IdempotencyRecordSchema },
  { name: OutboxEvent.name, schema: OutboxEventSchema },
]);

const repositories = [
  ShopRepository,
  ShopMemberRepository,
  CustomerRepository,
  ProductRepository,
  InvoiceRepository,
  InvoiceRevisionRepository,
  LedgerEntryRepository,
  PaymentRepository,
  IdempotencyRepository,
  OutboxRepository,
];

const services = [
  ShopsService,
  CustomersService,
  ProductsService,
  CategoriesService,
  NumberingService,
  LedgerService,
  AllocationService,
  ReconciliationService,
  InvoicesService,
  PaymentsService,
  AccountsService,
  ReportsService,
  IdempotencyService,
  CustomerAccountsService,
  AdminShopsService,
];

/**
 * shop-service (:3001): everything a shop owner does — shops, customers, products,
 * invoices, the ledger and payments. Receives traffic via the gateway; verifies the
 * gateway's JWT itself. Publishes shop.* events; consumes gateway.user.registered.
 */
@Module({
  imports: [
    CoreConfigModule.forRoot(() => env),
    createLoggerModule('shop-service', env.NODE_ENV),
    createDatabaseModule((e) => e.MONGO_URI as string),
    schemas,
    MessagingModule.forRoot({ service: 'shop-service' }),
    CoreAuthModule.forRoot(),
  ],
  controllers: [
    ShopsController,
    CustomersController,
    ProductsController,
    CategoriesController,
    UnitsController,
    InvoicesController,
    PaymentsController,
    AccountsController,
    ReportsController,
    InternalCustomerAccountsController,
    InternalShopsController,
    HealthController,
  ],
  providers: [
    FieldCipherProvider,
    GatewayClient,
    ShopAccessGuard,
    ShopOutboxRelay,
    UserRegisteredConsumer,
    ...repositories,
    ...services,
  ],
})
export class AppModule {}
