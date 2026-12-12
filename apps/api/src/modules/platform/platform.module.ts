import { Global, Module } from '@nestjs/common';
import { IdempotencyService } from './idempotency.service';
import { OutboxService } from './outbox.service';

/** Cross-cutting infrastructure used by every feature module. */
@Global()
@Module({
  providers: [IdempotencyService, OutboxService],
  exports: [IdempotencyService, OutboxService],
})
export class PlatformModule {}
