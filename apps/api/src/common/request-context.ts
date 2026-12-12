import { AsyncLocalStorage } from 'node:async_hooks';
import type { ShopPermission, ShopRole } from '@halkhata/shared';

/**
 * Per-request context, available anywhere in the call chain without passing it around.
 * The auth guard fills in the user; the shop guard fills in the tenant (shopId).
 * The tenant Mongoose plugin reads `shopId` from here to block cross-shop queries.
 */
export interface RequestContext {
  requestId: string;
  userId?: string;
  actorType?: 'user' | 'admin';
  shopId?: string;
  shopRole?: ShopRole;
  shopPermissions?: readonly ShopPermission[];
}

const storage = new AsyncLocalStorage<RequestContext>();

export const requestContext = {
  run<T>(context: RequestContext, fn: () => T): T {
    return storage.run(context, fn);
  },
  get(): RequestContext | undefined {
    return storage.getStore();
  },
  /** Merges values into the current request's context (no-op outside a request). */
  set(values: Partial<RequestContext>): void {
    const store = storage.getStore();
    if (store) Object.assign(store, values);
  },
};
