import type { GatewayEnv } from '../../config/env';

export interface ProxyRoute {
  /** Path prefix (matched on a segment boundary). */
  prefix: string;
  /** Prefixes under `prefix` that the gateway answers itself. */
  except?: string[];
  target: string;
  service: string;
}

/**
 * The public routing table. The gateway itself serves /v1/auth, /v1/admin/auth,
 * /v1/me (profile + KYC) and /v1/health; everything listed here is forwarded.
 * More specific prefixes must come first.
 */
export function proxyRoutes(env: GatewayEnv): ProxyRoute[] {
  return [
    { prefix: '/v1/shops', target: env.SHOP_SERVICE_URL, service: 'shop-service' },
    { prefix: '/v1/units', target: env.SHOP_SERVICE_URL, service: 'shop-service' },
    { prefix: '/v1/me/accounts', target: env.CUSTOMER_SERVICE_URL, service: 'customer-service' },
    {
      prefix: '/v1/admin',
      except: ['/v1/admin/auth'],
      target: env.ADMIN_SERVICE_URL,
      service: 'admin-service',
    },
  ];
}

const underPrefix = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);

export function matchRoute(routes: ProxyRoute[], path: string): ProxyRoute | undefined {
  return routes.find((r) => underPrefix(path, r.prefix) && !r.except?.some((e) => underPrefix(path, e)));
}
