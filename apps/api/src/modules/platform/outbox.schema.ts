import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { tenantScopedPlugin } from '../../database/tenant.plugin';

/**
 * Transactional outbox (docs/ARCHITECTURE.md §12). Domain events are written in the
 * same transaction as the change that caused them; a relay publishes them to RabbitMQ
 * (Phase 4), where workers send notifications and update reports. This guarantees an
 * event exists if and only if the change was committed.
 */
@Schema({ collection: 'outbox', timestamps: { createdAt: true, updatedAt: false } })
export class OutboxEvent {
  @Prop({ type: Types.ObjectId, required: true }) shopId!: Types.ObjectId;
  /** e.g. "invoice.created". */
  @Prop({ required: true }) event!: string;
  @Prop({ type: Types.ObjectId, required: true }) aggregateId!: Types.ObjectId;
  @Prop({ type: Object, required: true }) payload!: Record<string, unknown>;
  @Prop({ default: false }) published!: boolean;
  @Prop() publishedAt?: Date;
  createdAt!: Date;
}

export const OutboxEventSchema = SchemaFactory.createForClass(OutboxEvent);
OutboxEventSchema.plugin(tenantScopedPlugin);
OutboxEventSchema.index({ createdAt: 1 }, { partialFilterExpression: { published: false } });
// Published events are removed after 7 days.
OutboxEventSchema.index({ publishedAt: 1 }, { expireAfterSeconds: 7 * 24 * 60 * 60 });
