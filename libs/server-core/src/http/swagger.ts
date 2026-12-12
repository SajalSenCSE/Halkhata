import type { INestApplication } from '@nestjs/common';
import { ApiHeader, DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';

export const SWAGGER_PATH = 'docs';
export const SWAGGER_JSON_PATH = 'docs-json';

/** Docs are a development tool: never served in production, so the API map isn't public. */
export const swaggerEnabled = () => process.env.NODE_ENV !== 'production';

/**
 * Builds this service's OpenAPI document from its controllers and DTOs.
 * Routes marked @ApiExcludeController (the /internal API) are left out.
 */
export function createSwaggerDocument(app: INestApplication, title: string, description: string): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle(title)
    .setDescription(
      `${description}\n\nMoney is integer **poisha** (76000 = ৳760.00). ` +
        'Requests that create money records need an `Idempotency-Key` header (a new UUID per submit).',
    )
    .setVersion('1.0')
    .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }, 'bearer')
    .addSecurityRequirements('bearer')
    .addServer('/')
    .build();
  return SwaggerModule.createDocument(app, config);
}

/** Serves Swagger UI at /docs and the JSON at /docs-json (development only). */
export function setupSwagger(app: INestApplication, title: string, description: string): OpenAPIObject | undefined {
  if (!swaggerEnabled()) return undefined;
  const document = createSwaggerDocument(app, title, description);
  SwaggerModule.setup(SWAGGER_PATH, app, document, {
    jsonDocumentUrl: SWAGGER_JSON_PATH,
    customSiteTitle: title,
    swaggerOptions: { persistAuthorization: true },
  });
  return document;
}

/** Documents the required Idempotency-Key header on money-creating endpoints. */
export const ApiIdempotencyKey = () =>
  ApiHeader({
    name: 'idempotency-key',
    required: true,
    description: 'A new UUID for each form submission. Repeating it returns the first result instead of a duplicate.',
  });
