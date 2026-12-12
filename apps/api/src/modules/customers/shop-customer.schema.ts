import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { tenantScopedPlugin } from '../../database/tenant.plugin';

/**
 * A customer as one shop knows them (docs/ARCHITECTURE.md §6 #6).
 * The global person is in `users`; this holds only shop-specific data. `userId` is set
 * when the customer registers and verifies the same phone/email (Phase 3).
 *
 * `balance` is a cached projection of the ledger (positive = customer owes the shop,
 * negative = advance paid). Only LedgerService changes it, always in the same
 * transaction as a ledger entry.
 */
@Schema({ _id: false })
export class CustomerIdDoc {
  @Prop({ required: true, enum: ['nid', 'birth_certificate'] }) type!: 'nid' | 'birth_certificate';
  @Prop({ required: true }) numberEnc!: string;
  @Prop({ required: true }) last4!: string;
}
const CustomerIdDocSchema = SchemaFactory.createForClass(CustomerIdDoc);

@Schema({ collection: 'shop_customers', timestamps: true })
export class ShopCustomer {
  @Prop({ type: Types.ObjectId, required: true }) shopId!: Types.ObjectId;
  @Prop({ type: Types.ObjectId }) userId?: Types.ObjectId;
  @Prop({ required: true, trim: true, maxlength: 120 }) displayName!: string;
  /** Lower-cased displayName for index-backed prefix search. */
  @Prop({ required: true }) searchName!: string;
  @Prop() phone?: string;
  @Prop() email?: string;
  @Prop({ trim: true, maxlength: 300 }) address?: string;
  @Prop({ trim: true, maxlength: 500 }) note?: string;
  @Prop({ default: 'active', enum: ['active', 'inactive'] }) status!: 'active' | 'inactive';
  @Prop({ type: CustomerIdDocSchema }) idDoc?: CustomerIdDoc;
  /** Poisha. null = use the shop's default; 0 = no limit. */
  @Prop({ type: Number, default: null, min: 0 }) creditLimit!: number | null;
  @Prop({ default: 0, validate: Number.isSafeInteger }) balance!: number;
  /** Sequence number of the latest ledger entry for this customer. */
  @Prop({ default: 0 }) ledgerSeq!: number;
  @Prop() lastInvoiceAt?: Date;
  @Prop() lastPaymentAt?: Date;
}

export type ShopCustomerDoc = HydratedDocument<ShopCustomer>;
export const ShopCustomerSchema = SchemaFactory.createForClass(ShopCustomer);

ShopCustomerSchema.plugin(tenantScopedPlugin);
ShopCustomerSchema.index(
  { shopId: 1, phone: 1 },
  { unique: true, partialFilterExpression: { phone: { $type: 'string' } } },
);
ShopCustomerSchema.index(
  { shopId: 1, email: 1 },
  { unique: true, partialFilterExpression: { email: { $type: 'string' } } },
);
ShopCustomerSchema.index({ shopId: 1, searchName: 1, _id: 1 }); // name search, A–Z list
ShopCustomerSchema.index({ shopId: 1, balance: -1, _id: -1 }); // top debtors
ShopCustomerSchema.index({ userId: 1 }, { partialFilterExpression: { userId: { $exists: true } } });
