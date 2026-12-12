import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { createProxyMiddleware } from 'http-proxy-middleware';
import type { ClientRequest } from 'node:http';
import { REQUEST_ID_HEADER, SERVICE_TOKEN_HEADER } from '@halkhata/server-core';
import type { GatewayEnv } from '../../config/env';
import { matchRoute, proxyRoutes } from './routes';

type Req = Request;

/**
 * Forwards public requests to the owning service, unchanged (body streamed as-is,
 * so this must be mounted BEFORE any body parser). The downstream service checks
 * the JWT itself. A client can never send the internal service token through here.
 */
export function createGatewayProxy(env: GatewayEnv): RequestHandler {
  const routes = proxyRoutes(env);
  const proxies = new Map(
    routes.map((route) => [
      route.prefix,
      createProxyMiddleware<Req, Response>({
        target: route.target,
        changeOrigin: true,
        xfwd: true,
        proxyTimeout: 30_000,
        on: {
          proxyReq: (proxyReq: ClientRequest, req: Req) => {
            proxyReq.removeHeader(SERVICE_TOKEN_HEADER);
            if (req.id) proxyReq.setHeader(REQUEST_ID_HEADER, String(req.id));
          },
          error: (_err, req, res) => {
            const r = res as Response;
            if (r.headersSent || typeof r.status !== 'function') return void r.end?.();
            r.status(503)
              .type('application/problem+json')
              .json({
                type: 'about:blank',
                title: 'Service Unavailable',
                status: 503,
                code: 'UPSTREAM_UNAVAILABLE',
                detail: `${route.service} is not reachable. Please try again shortly.`,
                traceId: (req as Req).id,
              });
          },
        },
      }),
    ]),
  );

  return (req: Req, res: Response, next: NextFunction) => {
    const route = matchRoute(routes, req.path);
    if (!route) return next();
    return proxies.get(route.prefix)!(req, res, next);
  };
}
