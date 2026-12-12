import { Logger } from '@nestjs/common';
import type { EventEnvelope } from '@halkhata/shared';
import { RabbitMqService } from './rabbitmq.service';

/** What a service's outbox repository must provide to the relay. */
export interface OutboxStore {
  /** Oldest unpublished events first. */
  findUnpublished(limit: number): Promise<OutboxItem[]>;
  markPublished(ids: string[]): Promise<void>;
}

export interface OutboxItem {
  id: string;
  type: string;
  shopId?: string;
  payload: Record<string, unknown>;
  createdAt: Date;
}

/**
 * Moves committed events from a service's outbox collection to RabbitMQ.
 * Delivery is at-least-once: if publishing succeeds but marking fails, the event is
 * sent again, which is why every consumer must be idempotent (dedupe on event id).
 */
export class OutboxRelay {
  private readonly logger = new Logger(OutboxRelay.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly source: EventEnvelope['source'],
    private readonly store: OutboxStore,
    private readonly rabbit: RabbitMqService,
    private readonly intervalMs = 1000,
  ) {}

  start(): void {
    this.timer = setInterval(() => void this.tick(), this.intervalMs);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Publishes one batch. Public so tests can flush the outbox deterministically. */
  async tick(): Promise<number> {
    if (this.running || !this.rabbit.isConnected) return 0;
    this.running = true;
    try {
      const items = await this.store.findUnpublished(100);
      const published: string[] = [];
      for (const item of items) {
        await this.rabbit.publish({
          id: item.id,
          type: item.type,
          source: this.source,
          occurredAt: item.createdAt.toISOString(),
          shopId: item.shopId,
          data: item.payload,
        });
        published.push(item.id);
      }
      if (published.length) await this.store.markPublished(published);
      return published.length;
    } catch (err) {
      this.logger.warn(`Outbox relay paused: ${String(err)}`);
      return 0;
    } finally {
      this.running = false;
    }
  }
}
