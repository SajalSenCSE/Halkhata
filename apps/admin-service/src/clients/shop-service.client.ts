import { Inject, Injectable } from '@nestjs/common';
import { ENV, InternalHttpClient } from '@halkhata/server-core';
import type { AdminEnv } from '../config/env';
import { qs } from './query-string';

export type ShopStatus = 'trial' | 'active' | 'past_due' | 'suspended' | 'deactivated';

/** Shops live in shop-service; admin-service manages them through this client. */
@Injectable()
export class ShopServiceClient extends InternalHttpClient {
  constructor(@Inject(ENV) env: AdminEnv) {
    super(env.SHOP_SERVICE_URL, env.INTERNAL_SERVICE_TOKEN);
  }

  listShops(query: { status?: ShopStatus; q?: string; cursor?: string; limit?: number }): Promise<unknown> {
    return this.request('GET', `/internal/shops?${qs(query)}`);
  }

  getShop(shopId: string): Promise<unknown> {
    return this.request('GET', `/internal/shops/${shopId}`);
  }

  stats(): Promise<{ shops: { total: number; byStatus: Record<string, number> } }> {
    return this.request('GET', '/internal/shops/stats');
  }

  reviewShop(shopId: string, decision: 'verified' | 'rejected', note?: string): Promise<unknown> {
    return this.request('POST', `/internal/shops/${shopId}/verification`, { decision, note });
  }

  setStatus(shopId: string, status: ShopStatus): Promise<unknown> {
    return this.request('POST', `/internal/shops/${shopId}/status`, { status });
  }
}
