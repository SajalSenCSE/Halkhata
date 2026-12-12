import type { NestExpressApplication } from '@nestjs/platform-express';
import { SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';
import type { Express, Request, Response } from 'express';
import { createSwaggerDocument, SWAGGER_JSON_PATH, SWAGGER_PATH, swaggerEnabled } from '@halkhata/server-core';
import type { GatewayEnv } from '../../config/env';

interface SpecSource {
  key: string;
  name: string;
  /** Base URL of a downstream service; undefined = the gateway's own document. */
  url?: string;
}

/**
 * One Swagger page for the whole platform at http://localhost:3000/docs.
 * A dropdown switches between the gateway's own API and each service's API. Specs of
 * other services are fetched server-side (so no CORS), and every "Try it out" request
 * goes to the gateway, exactly like the real apps. Development only.
 */
export function setupGatewayDocs(app: NestExpressApplication, env: GatewayEnv): void {
  if (!swaggerEnabled()) return;

  const sources: SpecSource[] = [
    { key: 'gateway', name: 'Gateway: auth, me, KYC, admin login' },
    { key: 'shop', name: 'Shop service: shops, customers, invoices, payments', url: env.SHOP_SERVICE_URL },
    { key: 'customer', name: 'Customer service: my dues', url: env.CUSTOMER_SERVICE_URL },
    { key: 'admin', name: 'Admin service: KYC review, shops, audit', url: env.ADMIN_SERVICE_URL },
  ];

  const gatewayDoc = createSwaggerDocument(
    app,
    'Halkhata gateway',
    'All logins and the user’s own profile/KYC. Start here: POST /v1/auth/otp/request (the OTP is printed in the ' +
      'gateway log in development), then /v1/auth/register or /v1/auth/login, copy `accessToken` and press **Authorize**.',
  );

  const express = app.getHttpAdapter().getInstance() as Express;
  express.get(`/${SWAGGER_PATH}/specs/:key.json`, async (req: Request, res: Response) => {
    const source = sources.find((s) => s.key === req.params.key);
    if (!source) return res.status(404).json({ status: 404, code: 'NOT_FOUND', detail: 'Unknown API' });
    if (!source.url) return res.json(gatewayDoc);
    try {
      const upstream = await fetch(`${source.url}/${SWAGGER_JSON_PATH}`, { signal: AbortSignal.timeout(3000) });
      if (!upstream.ok) throw new Error(`HTTP ${upstream.status}`);
      const doc = (await upstream.json()) as OpenAPIObject;
      // "Try it out" must go through the gateway, never straight to the service.
      return res.json({ ...doc, servers: [{ url: '/', description: 'via gateway' }] });
    } catch {
      return res.status(503).json({
        status: 503,
        code: 'UPSTREAM_UNAVAILABLE',
        detail: `${source.name} is not running, so its API docs are unavailable.`,
      });
    }
  });

  SwaggerModule.setup(SWAGGER_PATH, app, gatewayDoc, {
    jsonDocumentUrl: SWAGGER_JSON_PATH,
    customSiteTitle: 'Halkhata API',
    explorer: true,
    swaggerOptions: {
      urls: sources.map((s) => ({ name: s.name, url: `/${SWAGGER_PATH}/specs/${s.key}.json` })),
      'urls.primaryName': sources[0].name,
      persistAuthorization: true,
      withCredentials: true,
    },
  });
}
