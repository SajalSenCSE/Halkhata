import { Injectable, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { BaseOutboxRepository, OutboxEvent, OutboxRelay, RabbitMqService } from '@halkhata/server-core';

/** The gateway's outbox (in the gateway database). */
@Injectable()
export class OutboxRepository extends BaseOutboxRepository {
  constructor(@InjectModel(OutboxEvent.name) model: Model<OutboxEvent>) {
    super(model);
  }
}

/** Publishes gateway events (user.registered, user.kyc_submitted) to RabbitMQ. */
@Injectable()
export class GatewayOutboxRelay implements OnApplicationBootstrap, OnApplicationShutdown {
  readonly relay: OutboxRelay;

  constructor(outbox: OutboxRepository, rabbit: RabbitMqService) {
    this.relay = new OutboxRelay('gateway', outbox, rabbit);
  }

  onApplicationBootstrap(): void {
    this.relay.start();
  }

  onApplicationShutdown(): void {
    this.relay.stop();
  }
}
