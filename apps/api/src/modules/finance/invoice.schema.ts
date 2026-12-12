import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { tenantScopedPlugin } from '../../database/tenant.plugin';

export const MAX_INVOICE_LINES = 300;

/**
 * A debit document: something the customer owes (docs/ARCHITECTURE.md §6 #8).
 * - kind 'sale': a normal invoice with items.
 * - kind 'opening': an opening balance carried over from the paper book (D9).
 * - kind 'adjustment': a manual debit correction.
 * Keeping all three here lets FIFO payment allocation treat every debt the same way.
 *
 * Items are snapshots: name, unit and price are copied at sale time.
 * Invariant (checked by reconciliation): paidAmount + dueAmount = total for posted docs,
 * and Σ dueAmount over a customer's posted docs = max(balance, 0).
 */
export type InvoiceKind = 'sale' | 'opening' | 'adjustment';
export type PaymentStatus = 'unpaid' | 'partial' | 'paid';

@Schema({ _id: true })
export class InvoiceItem {
  _id!: Types.ObjectId;
  @Prop({ type: Types.ObjectId }) productId?: Types.ObjectId;
  @Prop({ required: true, maxlength: 120 }) name!: string;
  @Prop({ required: true, maxlength: 20 }) unit!: string;
  /** Thousandths of a unit (0.25 kg = 250). */
  @Prop({ required: true, min: 1 }) qtyMilli!: number;
  /** Poisha per unit. */
  @Prop({ required: true, min: 0 }) unitPrice!: number;
  @Prop({ default: 0, min: 0 }) discount!: number;
  @Prop({ required: true, min: 0 }) lineTotal!: number;
}
export const InvoiceItemSchema = SchemaFactory.createForClass(InvoiceItem);

@Schema({ collection: 'invoices', timestamps: true })
export class Invoice {
  @Prop({ type: Types.ObjectId, required: true }) shopId!: Types.ObjectId;
  @Prop({ type: Types.ObjectId, required: true }) shopCustomerId!: Types.ObjectId;
  @Prop({ required: true, enum: ['sale', 'opening', 'adjustment'] }) kind!: InvoiceKind;
  @Prop({ required: true }) number!: string;
  /** Server time when issued (an opening balance may carry the date from the paper book). */
  @Prop({ required: true }) issuedAt!: Date;
  @Prop({ default: 'posted', enum: ['posted', 'void'] }) status!: 'posted' | 'void';
  @Prop({ default: 1 }) revision!: number;
  @Prop({ type: { name: String, phone: String }, _id: false })
  customerSnapshot!: { name: string; phone?: string };
  @Prop({
    type: [InvoiceItemSchema],
    default: [],
    validate: [(v: unknown[]) => v.length <= MAX_INVOICE_LINES, 'Too many invoice lines'],
  })
  items!: InvoiceItem[];
  @Prop({ required: true, min: 0 }) subtotal!: number;
  @Prop({ default: 0, min: 0 }) discount!: number;
  @Prop({ required: true, min: 0 }) total!: number;
  @Prop({ default: 0, min: 0 }) paidAmount!: number;
  @Prop({ required: true, min: 0 }) dueAmount!: number;
  @Prop({ default: 'unpaid', enum: ['unpaid', 'partial', 'paid'] }) paymentStatus!: PaymentStatus;
  /** When the due first reached zero; useful for days-to-pay analytics. */
  @Prop() fullyPaidAt?: Date;
  @Prop({ trim: true, maxlength: 500 }) note?: string;
  @Prop({ type: Types.ObjectId, required: true }) createdBy!: Types.ObjectId;
  @Prop({ type: Types.ObjectId, required: true }) ledgerEntryId!: Types.ObjectId;
  @Prop() editedAt?: Date;
  @Prop({ type: Types.ObjectId }) editedBy?: Types.ObjectId;
  @Prop() voidedAt?: Date;
  @Prop({ type: Types.ObjectId }) voidedBy?: Types.ObjectId;
  @Prop({ maxlength: 300 }) voidReason?: string;
}

export type InvoiceDoc = HydratedDocument<Invoice>;
export const InvoiceSchema = SchemaFactory.createForClass(Invoice);

InvoiceSchema.plugin(tenantScopedPlugin);
InvoiceSchema.index({ shopId: 1, number: 1 }, { unique: true });
InvoiceSchema.index({ shopId: 1, issuedAt: -1, _id: -1 }); // day book, date filters
InvoiceSchema.index({ shopId: 1, shopCustomerId: 1, issuedAt: -1, _id: -1 }); // customer history
// FIFO allocation: a customer's unpaid documents, oldest first.
InvoiceSchema.index(
  { shopId: 1, shopCustomerId: 1, issuedAt: 1, _id: 1 },
  { name: 'fifo_open', partialFilterExpression: { dueAmount: { $gt: 0 } } },
);
// Releasing credit (payment void): paid documents, newest first.
InvoiceSchema.index(
  { shopId: 1, shopCustomerId: 1, issuedAt: -1, _id: -1 },
  { name: 'lifo_paid', partialFilterExpression: { paidAmount: { $gt: 0 } } },
);

export function paymentStatusOf(total: number, paid: number): PaymentStatus {
  if (paid <= 0) return 'unpaid';
  return paid >= total ? 'paid' : 'partial';
}
