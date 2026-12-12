import { Inject, Injectable, Logger, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import amqp, { ChannelModel, ConfirmChannel, ConsumeMessage } from 'amqplib';
import { EVENTS_EXCHANGE, type EventEnvelope } from '@halkhata/shared';
import { BaseEnv, ENV } from '../config/env';

export const MESSAGING_OPTIONS = Symbol('MESSAGING_OPTIONS');
export interface MessagingOptions {
  /** Prefix for this service's queues, e.g. "shop-service". */
  service: string;
}

const DEAD_LETTER_EXCHANGE = 'halkhata.dlx';
const RECONNECT_MS = 3000;

type Handler = (event: EventEnvelope) => Promise<void>;
interface Subscription {
  queue: string;
  patterns: string[];
  handler: Handler;
}

/**
 * Thin wrapper over RabbitMQ:
 * - publish(): persistent messages with publisher confirms (the broker has stored it).
 * - subscribe(): a durable queue per consumer, bound to routing-key patterns. A message
 *   whose handler throws goes to "<queue>.dlq" for inspection instead of looping forever.
 * - Reconnects automatically and re-creates subscriptions.
 */
@Injectable()
export class RabbitMqService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(RabbitMqService.name);
  private connection?: ChannelModel;
  private channel?: ConfirmChannel;
  private readonly subscriptions: Subscription[] = [];
  private closing = false;
  private connecting?: Promise<void>;

  constructor(
    @Inject(ENV) private readonly env: BaseEnv,
    @Inject(MESSAGING_OPTIONS) private readonly options: MessagingOptions,
  ) {}

  async onModuleInit(): Promise<void> {
    // Don't block startup if the broker is down: the outbox keeps events until it's back.
    void this.connect();
  }

  async onApplicationShutdown(): Promise<void> {
    this.closing = true;
    // A connect started at boot may still be in flight: let it finish, then close it.
    await this.connecting?.catch(() => undefined);
    await this.connection?.close().catch(() => undefined);
  }

  get isConnected(): boolean {
    return Boolean(this.channel);
  }

  async publish(event: EventEnvelope): Promise<void> {
    const channel = await this.ready();
    channel.publish(EVENTS_EXCHANGE, event.type, Buffer.from(JSON.stringify(event)), {
      persistent: true,
      messageId: event.id,
      type: event.type,
      contentType: 'application/json',
      appId: this.options.service,
    });
    await channel.waitForConfirms();
  }

  async subscribe(name: string, patterns: string[], handler: Handler): Promise<void> {
    const sub = { queue: `${this.options.service}.${name}`, patterns, handler };
    this.subscriptions.push(sub);
    if (this.channel) await this.bind(this.channel, sub);
  }

  /** Waits for a connection (used by publish). */
  private async ready(): Promise<ConfirmChannel> {
    if (!this.channel) await this.connect();
    if (!this.channel) throw new Error('RabbitMQ is not connected');
    return this.channel;
  }

  private connect(): Promise<void> {
    this.connecting ??= this.doConnect().finally(() => (this.connecting = undefined));
    return this.connecting;
  }

  private async doConnect(): Promise<void> {
    try {
      const connection = await amqp.connect(this.env.RABBITMQ_URL);
      if (this.closing) {
        await connection.close().catch(() => undefined);
        return;
      }
      const channel = await connection.createConfirmChannel();
      await channel.assertExchange(EVENTS_EXCHANGE, 'topic', { durable: true });
      await channel.assertExchange(DEAD_LETTER_EXCHANGE, 'direct', { durable: true });
      await channel.prefetch(10);

      connection.on('error', (err) => this.logger.warn(`RabbitMQ connection error: ${String(err)}`));
      connection.on('close', () => {
        this.channel = undefined;
        this.connection = undefined;
        if (!this.closing) {
          this.logger.warn('RabbitMQ connection closed; reconnecting');
          setTimeout(() => void this.connect(), RECONNECT_MS);
        }
      });

      this.connection = connection;
      this.channel = channel;
      for (const sub of this.subscriptions) await this.bind(channel, sub);
      this.logger.log('Connected to RabbitMQ');
    } catch (err) {
      if (this.closing) return;
      this.logger.warn(`RabbitMQ unavailable (${String(err)}); retrying in ${RECONNECT_MS / 1000}s`);
      setTimeout(() => void this.connect(), RECONNECT_MS);
    }
  }

  private async bind(channel: ConfirmChannel, sub: Subscription): Promise<void> {
    const dlq = `${sub.queue}.dlq`;
    await channel.assertQueue(dlq, { durable: true });
    await channel.bindQueue(dlq, DEAD_LETTER_EXCHANGE, dlq);
    await channel.assertQueue(sub.queue, {
      durable: true,
      arguments: { 'x-dead-letter-exchange': DEAD_LETTER_EXCHANGE, 'x-dead-letter-routing-key': dlq },
    });
    for (const pattern of sub.patterns) await channel.bindQueue(sub.queue, EVENTS_EXCHANGE, pattern);

    await channel.consume(sub.queue, (msg: ConsumeMessage | null) => {
      if (!msg) return;
      void (async () => {
        try {
          const event = JSON.parse(msg.content.toString('utf8')) as EventEnvelope;
          await sub.handler(event);
          channel.ack(msg);
        } catch (err) {
          this.logger.error({ err, queue: sub.queue, messageId: msg.properties.messageId }, 'Event handler failed; sent to DLQ');
          channel.nack(msg, false, false);
        }
      })();
    });
  }
}
