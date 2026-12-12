import { Injectable } from '@nestjs/common';
import { ShopServiceClient, ShopStatus } from '../../../clients/shop-service.client';
import { AuditService } from '../../audit/services/audit.service';
import { ShopsQuery } from '../../dto';

/** Shop lifecycle for the platform admin. Every change is audited here. */
@Injectable()
export class ShopAdminService {
  constructor(
    private readonly shops: ShopServiceClient,
    private readonly audit: AuditService,
  ) {}

  list(query: ShopsQuery) {
    return this.shops.listShops(query);
  }

  get(shopId: string) {
    return this.shops.getShop(shopId);
  }

  async review(adminId: string, shopId: string, decision: 'verified' | 'rejected', note?: string) {
    const shop = await this.shops.reviewShop(shopId, decision, note);
    await this.audit.record(adminId, `shop.${decision}`, 'shop', shopId, note ? { note } : undefined);
    return shop;
  }

  async setStatus(adminId: string, shopId: string, status: ShopStatus, note?: string) {
    const shop = await this.shops.setStatus(shopId, status);
    await this.audit.record(adminId, `shop.status.${status}`, 'shop', shopId, note ? { note } : undefined);
    return shop;
  }

  async dashboard() {
    const { shops } = await this.shops.stats();
    return { shops };
  }
}
