import { Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
import { DEFAULT_LIMIT, NotFoundError, toPage } from '@halkhata/server-core';
import { ShopRepository, ShopRecord } from '../../shops/repositories/shop.repository';
import { toAdminShopView } from '../../shops/views';
import { AdminShopsQuery } from '../dto';

/** Platform-admin operations on shops (called by admin-service). */
@Injectable()
export class AdminShopsService {
  constructor(private readonly shops: ShopRepository) {}

  async list(query: AdminShopsQuery) {
    const limit = query.limit ?? DEFAULT_LIMIT;
    const rows = await this.shops.listAll({ status: query.status, q: query.q, cursor: query.cursor, limit });
    return toPage(rows, limit, '_id', toAdminShopView);
  }

  async get(shopId: Types.ObjectId) {
    return toAdminShopView(this.found(await this.shops.findById(shopId)));
  }

  async review(shopId: Types.ObjectId, decision: 'verified' | 'rejected', note?: string) {
    return toAdminShopView(this.found(await this.shops.setVerification(shopId, decision, note)));
  }

  async setStatus(shopId: Types.ObjectId, status: ShopRecord['status']) {
    return toAdminShopView(this.found(await this.shops.setStatus(shopId, status)));
  }

  async stats() {
    const rows = await this.shops.countByStatus();
    const byStatus = Object.fromEntries(rows.map((r) => [r._id, r.count]));
    return { shops: { total: rows.reduce((n, r) => n + r.count, 0), byStatus } };
  }

  private found(shop: ShopRecord | null): ShopRecord {
    if (!shop) throw new NotFoundError('Shop');
    return shop;
  }
}
