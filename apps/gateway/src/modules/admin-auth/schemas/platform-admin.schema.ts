import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

/**
 * Platform (SaaS owner) staff. Kept separate from `users` so a bug in customer or shop
 * flows can never turn someone into an admin (docs/ARCHITECTURE.md §6 #1).
 * TODO(Phase 5): mandatory TOTP two-factor login.
 */
@Schema({ collection: 'platform_admins', timestamps: true })
export class PlatformAdmin {
  @Prop({ required: true, lowercase: true, trim: true }) email!: string;
  @Prop({ required: true, select: false }) passwordHash!: string;
  @Prop({ required: true, trim: true, maxlength: 120 }) name!: string;
  @Prop({ default: 'super', enum: ['super', 'support', 'finance'] }) role!: 'super' | 'support' | 'finance';
  @Prop({ default: 'active', enum: ['active', 'disabled'] }) status!: 'active' | 'disabled';
  @Prop() lastLoginAt?: Date;
}

export type PlatformAdminDoc = HydratedDocument<PlatformAdmin>;
export const PlatformAdminSchema = SchemaFactory.createForClass(PlatformAdmin);
PlatformAdminSchema.index({ email: 1 }, { unique: true });
