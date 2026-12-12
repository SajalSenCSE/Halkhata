import type { GatewayEnv } from '../../config/env';
import { matchRoute, proxyRoutes } from './routes';

const env = {
  SHOP_SERVICE_URL: 'http://shop',
  CUSTOMER_SERVICE_URL: 'http://customer',
  ADMIN_SERVICE_URL: 'http://admin',
} as GatewayEnv;
const routes = proxyRoutes(env);
const target = (path: string) => matchRoute(routes, path)?.service ?? 'gateway';

describe('gateway routing table', () => {
  it.each([
    ['/v1/shops', 'shop-service'],
    ['/v1/shops/abc/invoices', 'shop-service'],
    ['/v1/units', 'shop-service'],
    ['/v1/me/accounts', 'customer-service'],
    ['/v1/me/accounts/1/ledger', 'customer-service'],
    ['/v1/admin/kyc', 'admin-service'],
    ['/v1/admin/shops/1/suspend', 'admin-service'],
    // answered by the gateway itself
    ['/v1/admin/auth/login', 'gateway'],
    ['/v1/auth/login', 'gateway'],
    ['/v1/me', 'gateway'],
    ['/v1/me/kyc', 'gateway'],
    ['/v1/health', 'gateway'],
    // prefix must end on a segment boundary
    ['/v1/shopsx', 'gateway'],
    ['/v1/administrator', 'gateway'],
    // never proxied
    ['/internal/users/1', 'gateway'],
  ])('%s → %s', (path, service) => {
    expect(target(path)).toBe(service);
  });
});
