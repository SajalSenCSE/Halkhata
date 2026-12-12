import { Injectable } from '@nestjs/common';
import { ClientSession, Types } from 'mongoose';
import { ShopCounter, ShopRepository } from '../../shops/repositories/shop.repository';

/**
 * Next per-shop document number, e.g. "INV-000123", "OB-000124", "RCP-000045".
 * The counter moves inside the caller's transaction, so numbers are never reused, and
 * a rolled-back transaction rolls the counter back too (no gaps from failures).
 */
@Injectable()
export class NumberingService {
  constructor(private readonly shops: ShopRepository) {}

  async next(session: ClientSession, shopId: Types.ObjectId, counter: ShopCounter, prefix: string): Promise<string> {
    const value = await this.shops.nextCounter(session, shopId, counter);
    return `${prefix}-${String(value).padStart(6, '0')}`;
  }
}
