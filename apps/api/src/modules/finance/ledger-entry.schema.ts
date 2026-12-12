import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { tenantScopedPlugin } from '../../database/tenant.plugin';

/**
 * The source of financial truth (docs/ARCHITECTURE.md §6 #9). APPEND-ONLY:
 * entries are never updated or deleted. Corrections are new entries.
 *
 * amount > 0 increases what the customer owes; amount < 0 decreases it.
 * seq is gapless per customer, enforced by a unique index.
 */
export const LEDGER_TYPES = [
  'OPENING_BALANCE', // +  paper-book due carried over
  'INVOICE', //         +  new sale
  'INVOICE_EDIT', //    ±  difference after an invoice edit
  'VOID', //            −  invoice / debit document cancelled
  'PAYMENT', //         −  cash received
  'PAYMENT_VOID', //    +  payment entered by mistake, reversed
  'ADJUSTMENT_DEBIT', // +  manual correction
  'ADJUSTMENT_CREDIT', // − manual correction (e.g. dispute resolved)
] as const;
export type LedgerType = (typeof LEDGER_TYPES)[number];
export type LedgerRefType = 'invoice' | 'payment' | 'manual';

@Schema({ collection: 'ledger_entries', timestamps: { createdAt: true, updatedAt: false } })
export class LedgerEntry {
  @Prop({ type: Types.ObjectId, required: true }) shopId!: Types.ObjectId;
  @Prop({ type: Types.ObjectId, required: true }) shopCustomerId!: Types.ObjectId;
  @Prop({ required: true, min: 1 }) seq!: number;
  @Prop({ type: String, required: true, enum: LEDGER_TYPES }) type!: LedgerType;
  @Prop({ required: true, validate: Number.isSafeInteger }) amount!: number;
  @Prop({ required: true, validate: Number.isSafeInteger }) balanceAfter!: number;
  @Prop({ type: String, required: true, enum: ['invoice', 'payment', 'manual'] }) refType!: LedgerRefType;
  @Prop({ type: Types.ObjectId, required: true }) refId!: Types.ObjectId;
  @Prop({ type: Types.ObjectId }) reversesEntryId?: Types.ObjectId;
  @Prop({ maxlength: 300 }) memo?: string;
  @Prop({ type: Types.ObjectId, required: true }) createdBy!: Types.ObjectId;
  createdAt!: Date;
}

export type LedgerEntryDoc = HydratedDocument<LedgerEntry>;
export const LedgerEntrySchema = SchemaFactory.createForClass(LedgerEntry);

LedgerEntrySchema.plugin(tenantScopedPlugin);
LedgerEntrySchema.index({ shopId: 1, shopCustomerId: 1, seq: 1 }, { unique: true });
LedgerEntrySchema.index({ shopId: 1, createdAt: -1 }); // shop day book
LedgerEntrySchema.index({ shopId: 1, refType: 1, refId: 1 });

// Enforce append-only at the model level.
const MUTATIONS = [
  'updateOne',
  'updateMany',
  'findOneAndUpdate',
  'replaceOne',
  'findOneAndReplace',
  'deleteOne',
  'deleteMany',
  'findOneAndDelete',
] as const;
for (const op of MUTATIONS) {
  LedgerEntrySchema.pre(op, () => {
    throw new Error(`ledger_entries is append-only: ${op} is not allowed`);
  });
}
LedgerEntrySchema.pre('save', function () {
  if (!this.isNew) throw new Error('ledger_entries is append-only: existing entries cannot be saved');
});
