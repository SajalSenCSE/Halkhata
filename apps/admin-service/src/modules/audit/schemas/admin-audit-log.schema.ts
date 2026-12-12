import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';

/**
 * Every action a platform admin takes (KYC decisions, shop verification, suspensions).
 * Owned by admin-service. Append-only; kept for 2 years.
 */
@Schema({ collection: 'admin_audit_logs', timestamps: { createdAt: true, updatedAt: false } })
export class AdminAuditLog {
  @Prop({ type: Types.ObjectId, required: true }) adminId!: Types.ObjectId;
  @Prop({ required: true, maxlength: 60 }) action!: string;
  @Prop({ required: true, enum: ['user', 'shop'] }) targetType!: 'user' | 'shop';
  @Prop({ type: Types.ObjectId, required: true }) targetId!: Types.ObjectId;
  @Prop({ type: Object }) details?: Record<string, unknown>;
  @Prop() requestId?: string;
  createdAt!: Date;
}

export const AdminAuditLogSchema = SchemaFactory.createForClass(AdminAuditLog);
AdminAuditLogSchema.index({ createdAt: -1, _id: -1 });
AdminAuditLogSchema.index({ targetType: 1, targetId: 1, createdAt: -1 });
AdminAuditLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: 2 * 365 * 24 * 60 * 60 });
