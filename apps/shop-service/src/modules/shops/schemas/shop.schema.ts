import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

/** The tenant root (docs/ARCHITECTURE.md §6 #4). Every shop-owned record points here by shopId. */
export type ShopStatus = 'trial' | 'active' | 'past_due' | 'suspended' | 'deactivated';

@Schema({ _id: false })
export class ShopAddress {
  @Prop({ required: true, trim: true, maxlength: 200 }) line!: string;
  @Prop({ trim: true, maxlength: 100 }) area?: string;
  @Prop({ trim: true, maxlength: 100 }) upazila?: string;
  @Prop({ required: true, trim: true, maxlength: 100 }) district!: string;
  @Prop({ trim: true, maxlength: 100 }) division?: string;
  @Prop({ trim: true, maxlength: 10 }) postCode?: string;
}
const ShopAddressSchema = SchemaFactory.createForClass(ShopAddress);

@Schema({ _id: false })
export class ShopDocument {
  @Prop({ trim: true, maxlength: 50 }) number?: string;
  @Prop() fileKey?: string;
  @Prop() expiresAt?: Date;
}
const ShopDocumentSchema = SchemaFactory.createForClass(ShopDocument);

@Schema({ _id: false })
export class ShopDocuments {
  @Prop({ type: ShopDocumentSchema }) tradeLicense?: ShopDocument;
  @Prop({ type: ShopDocumentSchema }) tin?: ShopDocument;
}
const ShopDocumentsSchema = SchemaFactory.createForClass(ShopDocuments);

@Schema({ _id: false })
export class ShopSettings {
  /** Poisha. 0 = no limit. */
  @Prop({ default: 0, min: 0 }) defaultCreditLimit!: number;
  @Prop({ default: 'warn', enum: ['warn', 'block'] }) creditPolicy!: 'warn' | 'block';
  @Prop({ default: 'INV', maxlength: 8 }) invoicePrefix!: string;
  @Prop({ default: 7, min: 1, max: 90 }) reminderDays!: number;
  @Prop({ default: false }) smsEnabled!: boolean;
  @Prop({ default: 'bn', enum: ['bn', 'en'] }) smsLanguage!: 'bn' | 'en';
}
const ShopSettingsSchema = SchemaFactory.createForClass(ShopSettings);

@Schema({ collection: 'shops', timestamps: true })
export class Shop {
  @Prop({ required: true, trim: true, maxlength: 120 }) name!: string;
  @Prop({ required: true }) slug!: string;
  @Prop() phone?: string;
  @Prop() email?: string;
  @Prop({ type: ShopAddressSchema, required: true }) address!: ShopAddress;
  @Prop({ trim: true, maxlength: 60 }) businessType?: string;
  @Prop({ type: Types.ObjectId, required: true }) ownerUserId!: Types.ObjectId;
  @Prop({ default: 'trial', enum: ['trial', 'active', 'past_due', 'suspended', 'deactivated'] })
  status!: ShopStatus;
  @Prop({ type: ShopDocumentsSchema, default: () => ({}) }) documents!: ShopDocuments;
  @Prop({
    type: { status: String, reviewedAt: Date, note: String },
    default: () => ({ status: 'pending' }),
  })
  verification!: { status: 'pending' | 'verified' | 'rejected'; reviewedAt?: Date; note?: string };
  @Prop({ type: ShopSettingsSchema, default: () => ({}) }) settings!: ShopSettings;
  /** Prepaid SMS segments left (projection of sms_credit_entries; Phase 4). */
  @Prop({ default: 0, min: 0 }) smsCredits!: number;
  /** Per-shop counters, incremented inside the creating transaction. */
  @Prop({ default: 0, min: 0 }) invoiceSeq!: number;
  @Prop({ default: 0, min: 0 }) receiptSeq!: number;
  /** Product categories: small and bounded, so embedded (cap enforced by CategoriesService). */
  @Prop({ type: [{ name: { type: String, required: true, maxlength: 60 } }], default: [] })
  categories!: { _id: Types.ObjectId; name: string }[];
}

export type ShopDoc = HydratedDocument<Shop>;
export const ShopSchema = SchemaFactory.createForClass(Shop);

ShopSchema.index({ slug: 1 }, { unique: true });
ShopSchema.index({ ownerUserId: 1 });
ShopSchema.index({ status: 1, createdAt: -1 }); // platform admin lists
