import { Injectable } from '@nestjs/common';
import { PageParams, ShopServiceClient } from '../../../clients/shop-service.client';

/**
 * The customer app's view: "what do I owe, and where?". Data comes from shop-service;
 * this service shapes it for the customer (totals across shops). Disputes and the
 * notification inbox (Phase 3) will be stored in this service's own database.
 */
@Injectable()
export class MyAccountsService {
  constructor(private readonly shops: ShopServiceClient) {}

  async list(userId: string) {
    const { data } = await this.shops.listAccounts(userId);
    const totalDue = data.reduce((sum, a) => sum + Math.max(0, a.balance), 0);
    const totalAdvance = data.reduce((sum, a) => sum + Math.max(0, -a.balance), 0);
    return { summary: { shops: data.length, totalDue, totalAdvance }, data };
  }

  invoices(userId: string, accountId: string, page: PageParams) {
    return this.shops.invoices(userId, accountId, page);
  }

  invoice(userId: string, accountId: string, invoiceId: string) {
    return this.shops.invoice(userId, accountId, invoiceId);
  }

  ledger(userId: string, accountId: string, page: PageParams) {
    return this.shops.ledger(userId, accountId, page);
  }
}
