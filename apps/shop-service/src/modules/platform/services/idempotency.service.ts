import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { ClientSession, Connection } from 'mongoose';
import { currentShopId, DomainError, sha256, withTransaction } from '@halkhata/server-core';
import { IdempotencyRepository } from '../repositories/idempotency.repository';

const KEY_FORMAT = /^[A-Za-z0-9_-]{8,100}$/;

/**
 * Runs a money-changing operation at most once per Idempotency-Key (README §5.3).
 *
 * The key record is inserted FIRST inside the transaction, so two concurrent requests
 * with the same key conflict immediately; MongoDB aborts one, and that one then
 * returns the winner's stored response. If the operation fails, the whole transaction
 * (including the key) rolls back, so the client can safely retry with the same key.
 */
@Injectable()
export class IdempotencyService {
  constructor(
    private readonly records: IdempotencyRepository,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  async execute<T>(key: string | undefined, request: unknown, work: (session: ClientSession) => Promise<T>): Promise<T> {
    if (!key || !KEY_FORMAT.test(key)) {
      throw new DomainError(
        'IDEMPOTENCY_KEY_REQUIRED',
        'Send an Idempotency-Key header (a new UUID for each form submission)',
        HttpStatus.BAD_REQUEST,
      );
    }
    const shopId = currentShopId();
    const requestHash = sha256(JSON.stringify(request ?? null));

    const existing = await this.records.find(shopId, key);
    if (existing) return this.replay<T>(existing, requestHash);

    try {
      return await withTransaction(this.connection, async (session) => {
        const recordId = await this.records.claim(session, shopId, key, requestHash);
        const result = await work(session);
        await this.records.saveResponse(session, shopId, recordId, result);
        return result;
      });
    } catch (error) {
      if (isDuplicateOf(error, 'key')) {
        const winner = await this.records.find(shopId, key);
        if (winner?.response !== undefined) return this.replay<T>(winner, requestHash);
        throw new DomainError('IDEMPOTENCY_IN_PROGRESS', 'The same request is still being processed', HttpStatus.CONFLICT);
      }
      throw error;
    }
  }

  private replay<T>(record: { requestHash: string; response?: unknown }, requestHash: string): T {
    if (record.requestHash !== requestHash) {
      throw new DomainError(
        'IDEMPOTENCY_KEY_REUSED',
        'This Idempotency-Key was already used for a different request',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    return record.response as T;
  }
}

function isDuplicateOf(error: unknown, field: string): boolean {
  const e = error as { code?: number; keyPattern?: Record<string, unknown> };
  return e?.code === 11000 && Boolean(e.keyPattern && field in e.keyPattern);
}
