import { DynamicModule, Global, Module } from '@nestjs/common';
import { MESSAGING_OPTIONS, MessagingOptions, RabbitMqService } from './rabbitmq.service';

@Global()
@Module({})
export class MessagingModule {
  static forRoot(options: MessagingOptions): DynamicModule {
    return {
      module: MessagingModule,
      providers: [{ provide: MESSAGING_OPTIONS, useValue: options }, RabbitMqService],
      exports: [RabbitMqService],
    };
  }
}
