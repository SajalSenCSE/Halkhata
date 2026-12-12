import { ClientSession, Model, Types } from 'mongoose';
import type { OutboxItem, OutboxStore } from '../messaging/outbox-relay';
import { OutboxEvent } from './outbox.schema';

/**
 * Data access for a service's outbox. Services extend this with an @Injectable class
 * that injects their own model (see e.g. shop-service OutboxRepository).
 * The outbox is read cross-tenant by the relay, so it is not tenant-scoped.
 */
export class BaseOutboxRepository implements OutboxStore {
  constructor(protected readonly model: Model<OutboxEvent>) {}

  /** Must be called inside the transaction of the change that caused the event. */
  async add(
    session: ClientSession,
    event: { type: string; aggregateId: Types.ObjectId; payload: Record<string, unknown>; shopId?: Types.ObjectId },
  ): Promise<void> {
    await this.model.create([{ ...event, payload: { v: 1, ...event.payload } }], { session });
  }

  async findUnpublished(limit: number): Promise<OutboxItem[]> {
    const rows = await this.model.find({ published: false }).sort({ createdAt: 1 }).limit(limit).lean();
    return rows.map((r) => ({
      id: r._id.toString(),
      type: r.type,
      shopId: r.shopId?.toString(),
      payload: r.payload,
      createdAt: r.createdAt,
    }));
  }

  async markPublished(ids: string[]): Promise<void> {
    await this.model.updateMany(
      { _id: { $in: ids.map((id) => new Types.ObjectId(id)) } },
      { $set: { published: true, publishedAt: new Date() } },
    );
  }
}
