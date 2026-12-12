import { Inject, Injectable } from '@nestjs/common';
import { ENV, InternalHttpClient } from '@halkhata/server-core';
import type { CustomerEnv } from '../config/env';

export interface ShopAccount {
  id: string;
  shop: { id: string; name: string; phone: string | null; address: unknown } | null;
  displayName: string;
  balance: number;
  lastInvoiceAt: string | null;
  lastPaymentAt: string | null;
}

export interface PageParams {
  cursor?: string;
  limit?: number;
}

/**
 * Reads a person's accounts from shop-service (which owns invoices and the ledger).
 * Every call names the user; shop-service checks the account belongs to them.
 */
@Injectable()
export class ShopServiceClient extends InternalHttpClient {
  constructor(@Inject(ENV) env: CustomerEnv) {
    super(env.SHOP_SERVICE_URL, env.INTERNAL_SERVICE_TOKEN);
  }

  listAccounts(userId: string): Promise<{ data: ShopAccount[] }> {
    return this.request('GET', `/internal/customer-accounts?${qs({ userId })}`);
  }

  invoices(userId: string, accountId: string, page: PageParams): Promise<unknown> {
    return this.request('GET', `/internal/customer-accounts/${accountId}/invoices?${qs({ userId, ...page })}`);
  }

  invoice(userId: string, accountId: string, invoiceId: string): Promise<unknown> {
    return this.request('GET', `/internal/customer-accounts/${accountId}/invoices/${invoiceId}?${qs({ userId })}`);
  }

  ledger(userId: string, accountId: string, page: PageParams): Promise<unknown> {
    return this.request('GET', `/internal/customer-accounts/${accountId}/ledger?${qs({ userId, ...page })}`);
  }
}

function qs(params: Record<string, string | number | undefined>): string {
  const defined = Object.entries(params).filter((e): e is [string, string | number] => e[1] !== undefined);
  return new URLSearchParams(defined.map(([k, v]) => [k, String(v)])).toString();
}
