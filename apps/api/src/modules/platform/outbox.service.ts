import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import { OutboxEvent } from './outbox.schema';

/** Event names. Versioned payloads are documented in docs/ARCHITECTURE.md §14. */
export type DomainEventName =
  | 'customer.created'
  | 'invoice.created'
  | 'invoice.edited'
  | 'invoice.voided'
  | 'payment.recorded'
  | 'payment.voided'
  | 'ledger.adjusted';

@Injectable()
export class OutboxService {
  constructor(@InjectModel(OutboxEvent.name) private readonly outbox: Model<OutboxEvent>) {}

  /** Must be called inside the transaction of the change that caused the event. */
  async add(
    session: ClientSession,
    shopId: Types.ObjectId,
    event: DomainEventName,
    aggregateId: Types.ObjectId,
    payload: Record<string, unknown>,
  ): Promise<void> {
    await this.outbox.create([{ shopId, event, aggregateId, payload: { v: 1, ...payload } }], {
      session,
    });
  }
}
