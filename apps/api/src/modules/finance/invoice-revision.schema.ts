import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { tenantScopedPlugin } from '../../database/tenant.plugin';
import { InvoiceItem, InvoiceItemSchema } from './invoice.schema';

/**
 * The previous version of an invoice, saved each time the owner edits it (D4).
 * Only edited invoices create documents here, so storage grows with edits, not sales.
 */
@Schema({ collection: 'invoice_revisions', timestamps: { createdAt: true, updatedAt: false } })
export class InvoiceRevision {
  @Prop({ type: Types.ObjectId, required: true }) shopId!: Types.ObjectId;
  @Prop({ type: Types.ObjectId, required: true }) invoiceId!: Types.ObjectId;
  /** The revision number this document preserves. */
  @Prop({ required: true }) revision!: number;
  @Prop({ type: [InvoiceItemSchema], default: [] }) items!: InvoiceItem[];
  @Prop({ required: true }) subtotal!: number;
  @Prop({ required: true }) discount!: number;
  @Prop({ required: true }) total!: number;
  @Prop() note?: string;
  /** When and by whom this version was replaced, and why. */
  @Prop({ required: true }) replacedAt!: Date;
  @Prop({ type: Types.ObjectId, required: true }) replacedBy!: Types.ObjectId;
  @Prop({ maxlength: 300 }) editReason?: string;
}

export type InvoiceRevisionDoc = HydratedDocument<InvoiceRevision>;
export const InvoiceRevisionSchema = SchemaFactory.createForClass(InvoiceRevision);

InvoiceRevisionSchema.plugin(tenantScopedPlugin);
InvoiceRevisionSchema.index({ shopId: 1, invoiceId: 1, revision: 1 }, { unique: true });
InvoiceRevisionSchema.index({ shopId: 1, replacedAt: -1 });
