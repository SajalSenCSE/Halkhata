import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { randomUUID } from 'node:crypto';
import { ProblemDetailsFilter } from './problem-details.filter';
import { requestContext } from './request-context';

export const REQUEST_ID_HEADER = 'x-request-id';

/**
 * The HTTP setup shared by every service (and by their tests, so both behave the same):
 * request ids, security headers, validation and one error format.
 */
export function configureApp(
  app: NestExpressApplication,
  options: { corsOrigins?: string[]; globalPrefix?: boolean } = {},
): void {
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Reuse the caller's request id (set by the gateway) so logs line up across services.
  app.use((req: Request & { id?: string }, res: Response, next: NextFunction) => {
    const incoming = req.headers[REQUEST_ID_HEADER];
    const id = typeof incoming === 'string' && /^[\w-]{8,64}$/.test(incoming) ? incoming : randomUUID();
    req.id = id;
    res.setHeader(REQUEST_ID_HEADER, id);
    requestContext.run({ requestId: id }, () => next());
  });

  app.use(helmet());
  app.use(cookieParser());
  if (options.corsOrigins) app.enableCors({ origin: options.corsOrigins, credentials: true });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true, // strip unknown fields
      forbidNonWhitelisted: true, // …and reject requests that send them
      transform: true,
      stopAtFirstError: true,
    }),
  );
  app.useGlobalFilters(new ProblemDetailsFilter());
  app.enableShutdownHooks();
}
