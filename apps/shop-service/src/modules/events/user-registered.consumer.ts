import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Types } from 'mongoose';
import { USER_REGISTERED, type EventEnvelope, type UserRegisteredData } from '@halkhata/shared';
import { RabbitMqService } from '@halkhata/server-core';
import { CustomerRepository } from '../customers/repositories/customer.repository';

/**
 * When a person registers in the gateway with a verified phone/email, every shop that
 * recorded that phone/email as a customer gets linked to the account (A8), so the
 * customer app can show those dues. Idempotent: re-delivery links nothing new.
 */
@Injectable()
export class UserRegisteredConsumer implements OnApplicationBootstrap {
  private readonly logger = new Logger(UserRegisteredConsumer.name);

  constructor(
    private readonly rabbit: RabbitMqService,
    private readonly customers: CustomerRepository,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.rabbit.subscribe('link-customers', [USER_REGISTERED], async (e) => {
      await this.handle(e as unknown as EventEnvelope<UserRegisteredData>);
    });
  }

  async handle(event: EventEnvelope<UserRegisteredData>): Promise<number> {
    const { userId, verifiedPhone, verifiedEmail } = event.data;
    if (!Types.ObjectId.isValid(userId)) return 0;
    const linked = await this.customers.linkUserByContact(new Types.ObjectId(userId), verifiedPhone, verifiedEmail);
    if (linked > 0) this.logger.log({ userId, linked }, 'Linked shop customers to registered user');
    return linked;
  }
}
