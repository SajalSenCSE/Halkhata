import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

/**
 * One document per real person (docs/ARCHITECTURE.md §6 #2). The same user can be a
 * customer at many shops and also own a shop. Shop-specific customer data lives in
 * `shop_customers`, never here.
 */
export type KycDocType = 'nid' | 'birth_certificate';
export type KycStatus = 'none' | 'pending' | 'verified' | 'rejected';

@Schema({ _id: false })
export class Kyc {
  @Prop({ type: String, enum: ['nid', 'birth_certificate'] }) docType?: KycDocType;
  /** AES-256-GCM ciphertext; never store or log the plain number. */
  @Prop() numberEnc?: string;
  @Prop() numberLast4?: string;
  @Prop() nameOnDoc?: string;
  @Prop() dob?: Date;
  /** Object-storage keys for the scans (added when uploads are implemented). */
  @Prop() frontFileKey?: string;
  @Prop() backFileKey?: string;
  @Prop({ type: String, enum: ['none', 'pending', 'verified', 'rejected'], default: 'none' })
  status!: KycStatus;
  @Prop() rejectReason?: string;
  @Prop() submittedAt?: Date;
  @Prop() reviewedAt?: Date;
}
const KycSchema = SchemaFactory.createForClass(Kyc);

@Schema({ _id: false })
export class NotificationPrefs {
  @Prop({ default: true }) sms!: boolean;
  @Prop({ default: true }) email!: boolean;
  @Prop({ default: true }) push!: boolean;
}
const NotificationPrefsSchema = SchemaFactory.createForClass(NotificationPrefs);

@Schema({ collection: 'users', timestamps: true })
export class User {
  /** E.164, e.g. +8801712345678. */
  @Prop() phone?: string;
  @Prop() phoneVerifiedAt?: Date;
  /** Lower-cased. */
  @Prop() email?: string;
  @Prop() emailVerifiedAt?: Date;
  @Prop({ required: true, select: false }) passwordHash!: string;
  @Prop({ required: true, trim: true, maxlength: 120 }) name!: string;
  @Prop({ default: 'bn', enum: ['bn', 'en'] }) locale!: 'bn' | 'en';
  @Prop({ default: 'active', enum: ['active', 'disabled'] }) status!: 'active' | 'disabled';
  @Prop({ type: NotificationPrefsSchema, default: () => ({}) }) notificationPrefs!: NotificationPrefs;
  @Prop({ type: KycSchema, default: () => ({ status: 'none' }) }) kyc!: Kyc;
  @Prop() lastLoginAt?: Date;
}

export type UserDocument = HydratedDocument<User>;
export const UserSchema = SchemaFactory.createForClass(User);

// Unique only when present: a user may sign up with phone, email, or both.
UserSchema.index(
  { phone: 1 },
  { unique: true, partialFilterExpression: { phone: { $type: 'string' } } },
);
UserSchema.index(
  { email: 1 },
  { unique: true, partialFilterExpression: { email: { $type: 'string' } } },
);
// Platform admin review queue.
UserSchema.index({ 'kyc.status': 1 }, { partialFilterExpression: { 'kyc.status': 'pending' } });
