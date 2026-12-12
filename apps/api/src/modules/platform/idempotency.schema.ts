import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { tenantScopedPlugin } from '../../database/tenant.plugin';

/**
 * Remembers the response to each Idempotency-Key for 24 hours, so a retried request
 * (double tap, flaky network) returns the first result instead of creating a duplicate.
 * The record is written inside the same transaction as the business change.
 */
@Schema({ collection: 'idempotency_keys', timestamps: { createdAt: true, updatedAt: false } })
export class IdempotencyRecord {
  @Prop({ type: Types.ObjectId, required: true }) shopId!: Types.ObjectId;
  @Prop({ required: true }) key!: string;
  @Prop({ required: true }) requestHash!: string;
  @Prop({ type: Object }) response?: unknown;
  createdAt!: Date;
}

export const IdempotencyRecordSchema = SchemaFactory.createForClass(IdempotencyRecord);
IdempotencyRecordSchema.plugin(tenantScopedPlugin);
IdempotencyRecordSchema.index({ shopId: 1, key: 1 }, { unique: true });
IdempotencyRecordSchema.index({ createdAt: 1 }, { expireAfterSeconds: 24 * 60 * 60 });
