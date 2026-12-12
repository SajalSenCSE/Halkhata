import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { tenantScopedPlugin } from '../../database/tenant.plugin';

/**
 * Money received from a customer (docs/ARCHITECTURE.md §6 #10). v1 is cash only (D1);
 * `reference` can hold a bKash TrxID typed by the owner. Online gateways come later.
 * `allocations` records which documents this payment paid off when it was recorded (FIFO).
 */
@Schema({ collection: 'payments', timestamps: true })
export class Payment {
  @Prop({ type: Types.ObjectId, required: true }) shopId!: Types.ObjectId;
  @Prop({ type: Types.ObjectId, required: true }) shopCustomerId!: Types.ObjectId;
  @Prop({ required: true }) receiptNo!: string;
  @Prop({ required: true, min: 1, validate: Number.isSafeInteger }) amount!: number;
  @Prop({ default: 'cash', enum: ['cash'] }) method!: 'cash';
  @Prop({ default: 'succeeded', enum: ['succeeded', 'void'] }) status!: 'succeeded' | 'void';
  @Prop({ trim: true, maxlength: 100 }) reference?: string;
  @Prop({ trim: true, maxlength: 300 }) note?: string;
  @Prop({
    type: [{ invoiceId: Types.ObjectId, number: String, amount: Number, _id: false }],
    default: [],
  })
  allocations!: { invoiceId: Types.ObjectId; number: string; amount: number }[];
  /** Part of the payment not applied to any document: kept as advance credit. */
  @Prop({ default: 0, min: 0 }) unallocated!: number;
  @Prop({ required: true }) receivedAt!: Date;
  @Prop({ type: Types.ObjectId, required: true }) recordedBy!: Types.ObjectId;
  @Prop({ type: Types.ObjectId, required: true }) ledgerEntryId!: Types.ObjectId;
  @Prop() voidedAt?: Date;
  @Prop({ type: Types.ObjectId }) voidedBy?: Types.ObjectId;
  @Prop({ maxlength: 300 }) voidReason?: string;
}

export type PaymentDoc = HydratedDocument<Payment>;
export const PaymentSchema = SchemaFactory.createForClass(Payment);

PaymentSchema.plugin(tenantScopedPlugin);
PaymentSchema.index({ shopId: 1, receiptNo: 1 }, { unique: true });
PaymentSchema.index({ shopId: 1, receivedAt: -1, _id: -1 });
PaymentSchema.index({ shopId: 1, shopCustomerId: 1, receivedAt: -1, _id: -1 });
