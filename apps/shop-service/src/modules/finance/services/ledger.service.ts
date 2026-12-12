import { HttpStatus, Injectable } from '@nestjs/common';
import { ClientSession, Types } from 'mongoose';
import { formatBdt } from '@halkhata/shared';
import { DomainError, NotFoundError } from '@halkhata/server-core';
import { CustomerRepository } from '../../customers/repositories/customer.repository';
import { ShopRepository } from '../../shops/repositories/shop.repository';
import { LedgerEntryRecord, LedgerEntryRepository } from '../repositories/ledger-entry.repository';
import { LedgerRefType, LedgerType } from '../schemas/ledger-entry.schema';

export interface PostInput {
  shopId: Types.ObjectId;
  customerId: Types.ObjectId;
  type: LedgerType;
  /** Signed poisha: + customer owes more, − customer owes less. */
  amount: number;
  refType: LedgerRefType;
  refId: Types.ObjectId;
  createdBy: Types.ObjectId;
  memo?: string;
  reversesEntryId?: Types.ObjectId;
  /** Check the customer's credit limit (only applied when amount > 0). */
  creditCheck?: { confirmOverLimit?: boolean };
  /** Which "last activity" timestamp to update on the customer. */
  touch?: 'invoice' | 'payment';
}

export interface PostResult {
  entry: LedgerEntryRecord;
  balanceBefore: number;
  balanceAfter: number;
  /** Advance credit the customer had before this entry (max(0, −balanceBefore)). */
  advanceBefore: number;
  warnings: string[];
}

/** Within this fraction of the limit we warn that the customer is close to it. */
const NEAR_LIMIT_RATIO = 0.8;

/**
 * The ONLY code allowed to change a customer's balance (docs/ARCHITECTURE.md §11).
 *
 * Every call must run inside a transaction. The $inc on the customer document takes a
 * write lock on that customer: two transactions changing the same customer at once
 * conflict, MongoDB aborts one, and withTransaction retries it. That serialises all money
 * movement per customer, while different customers never block each other.
 */
@Injectable()
export class LedgerService {
  constructor(
    private readonly entries: LedgerEntryRepository,
    private readonly customers: CustomerRepository,
    private readonly shops: ShopRepository,
  ) {}

  async post(session: ClientSession, input: PostInput): Promise<PostResult> {
    if (!Number.isSafeInteger(input.amount) || input.amount === 0) {
      throw new Error(`Invalid ledger amount: ${input.amount}`);
    }
    const customer = await this.customers.findById(input.shopId, input.customerId, session);
    if (!customer) throw new NotFoundError('Customer');

    const warnings =
      input.creditCheck && input.amount > 0
        ? await this.checkCreditLimit(session, input, customer.balance, customer.creditLimit)
        : [];

    const now = new Date();
    const touch: Record<string, Date> =
      input.touch === 'invoice' ? { lastInvoiceAt: now } : input.touch === 'payment' ? { lastPaymentAt: now } : {};
    const updated = await this.customers.incrementBalance(session, input.shopId, input.customerId, input.amount, touch);
    if (!updated) throw new NotFoundError('Customer');

    const entry = await this.entries.append(session, {
      shopId: input.shopId,
      shopCustomerId: input.customerId,
      seq: updated.ledgerSeq,
      type: input.type,
      amount: input.amount,
      balanceAfter: updated.balance,
      refType: input.refType,
      refId: input.refId,
      reversesEntryId: input.reversesEntryId,
      memo: input.memo,
      createdBy: input.createdBy,
    });
    const balanceBefore = updated.balance - input.amount;
    return {
      entry,
      balanceBefore,
      balanceAfter: updated.balance,
      advanceBefore: Math.max(0, -balanceBefore),
      warnings,
    };
  }

  /**
   * Limit = the customer's own limit, else the shop default; 0 means no limit.
   * Policy 'block' refuses; policy 'warn' requires the owner to confirm (confirmOverLimit).
   */
  private async checkCreditLimit(
    session: ClientSession,
    input: PostInput,
    balance: number,
    customerLimit: number | null,
  ): Promise<string[]> {
    const settings = await this.shops.getSettings(input.shopId, session);
    const limit = customerLimit ?? settings?.defaultCreditLimit ?? 0;
    if (limit <= 0) return [];

    const newBalance = balance + input.amount;
    const details = { limit, balance, newBalance };
    if (newBalance > limit) {
      if (settings?.creditPolicy === 'block') {
        throw new DomainError(
          'CREDIT_LIMIT_EXCEEDED',
          `This would bring the due to ${formatBdt(newBalance)}, over the limit of ${formatBdt(limit)}`,
          HttpStatus.UNPROCESSABLE_ENTITY,
          [],
          details,
        );
      }
      if (!input.creditCheck?.confirmOverLimit) {
        throw new DomainError(
          'CREDIT_LIMIT_CONFIRM_REQUIRED',
          `The due will be ${formatBdt(newBalance)}, over the limit of ${formatBdt(limit)}. Confirm to continue.`,
          HttpStatus.CONFLICT,
          [],
          details,
        );
      }
      return ['CREDIT_LIMIT_EXCEEDED'];
    }
    return newBalance >= limit * NEAR_LIMIT_RATIO ? ['CREDIT_LIMIT_NEAR'] : [];
  }
}
