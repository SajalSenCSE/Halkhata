import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';

/**
 * Transactional outbox: events are written in the same transaction as the change that
 * caused them, then the OutboxRelay publishes them to RabbitMQ. Each service registers
 * this schema in its own database (collection "outbox").
 */
@Schema({ collection: 'outbox', timestamps: { createdAt: true, updatedAt: false } })
export class OutboxEvent {
  /** Set for shop-scoped events; absent for platform-level events (e.g. user registered). */
  @Prop({ type: Types.ObjectId }) shopId?: Types.ObjectId;
  /** Routing key, e.g. "shop.invoice.created". */
  @Prop({ required: true }) type!: string;
  @Prop({ type: Types.ObjectId, required: true }) aggregateId!: Types.ObjectId;
  @Prop({ type: Object, required: true }) payload!: Record<string, unknown>;
  @Prop({ default: false }) published!: boolean;
  @Prop() publishedAt?: Date;
  createdAt!: Date;
}

export const OutboxEventSchema = SchemaFactory.createForClass(OutboxEvent);
OutboxEventSchema.index({ createdAt: 1 }, { partialFilterExpression: { published: false } });
// Published events are removed after 7 days.
OutboxEventSchema.index({ publishedAt: 1 }, { expireAfterSeconds: 7 * 24 * 60 * 60 });
