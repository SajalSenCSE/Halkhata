import { Global, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Session, SessionSchema } from '../modules/auth/session.schema';
import { Product, ProductSchema } from '../modules/catalog/product.schema';
import { ShopCustomer, ShopCustomerSchema } from '../modules/customers/shop-customer.schema';
import { Invoice, InvoiceSchema } from '../modules/finance/invoice.schema';
import { InvoiceRevision, InvoiceRevisionSchema } from '../modules/finance/invoice-revision.schema';
import { LedgerEntry, LedgerEntrySchema } from '../modules/finance/ledger-entry.schema';
import { Payment, PaymentSchema } from '../modules/finance/payment.schema';
import { IdempotencyRecord, IdempotencyRecordSchema } from '../modules/platform/idempotency.schema';
import { OutboxEvent, OutboxEventSchema } from '../modules/platform/outbox.schema';
import { ShopMember, ShopMemberSchema } from '../modules/shops/shop-member.schema';
import { Shop, ShopSchema } from '../modules/shops/shop.schema';
import { User, UserSchema } from '../modules/users/user.schema';

/**
 * Registers every Mongoose model once, globally. Feature modules inject the models they
 * need with @InjectModel; ownership rules (e.g. only the ledger writes ledger_entries)
 * are enforced by code review and the module boundaries in README §4.
 */
const models = MongooseModule.forFeature([
  { name: User.name, schema: UserSchema },
  { name: Session.name, schema: SessionSchema },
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

@Global()
@Module({ imports: [models], exports: [models] })
export class ModelsModule {}
