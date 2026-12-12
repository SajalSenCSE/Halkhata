import { Injectable, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { BaseOutboxRepository, OutboxEvent, OutboxRelay, RabbitMqService } from '@halkhata/server-core';

/** shop-service's outbox (in the shop database). Written in the same transaction as the change. */
@Injectable()
export class OutboxRepository extends BaseOutboxRepository {
  constructor(@InjectModel(OutboxEvent.name) model: Model<OutboxEvent>) {
    super(model);
  }
}

/** Publishes shop events (invoice.created, payment.recorded, …) to RabbitMQ. */
@Injectable()
export class ShopOutboxRelay implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly relay: OutboxRelay;

  constructor(outbox: OutboxRepository, rabbit: RabbitMqService) {
    this.relay = new OutboxRelay('shop-service', outbox, rabbit);
  }

  onApplicationBootstrap(): void {
    if (process.env.NODE_ENV !== 'test') this.relay.start();
  }

  onApplicationShutdown(): void {
    this.relay.stop();
  }
}
