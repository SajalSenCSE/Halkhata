import { HttpStatus, Logger } from '@nestjs/common';
import { SERVICE_TOKEN_HEADER } from '../auth/auth.guards';
import { REQUEST_ID_HEADER } from './configure-app';
import { DomainError } from './errors';
import { requestContext } from './request-context';

/**
 * Base class for typed clients that call another service's /internal API.
 * Adds the service token and the current request id, applies a timeout, and turns
 * network failures into a clear 503 instead of a hanging request.
 * A 4xx answer from the other service is passed through with its code.
 */
export abstract class InternalHttpClient {
  protected readonly logger = new Logger(this.constructor.name);

  protected constructor(
    private readonly baseUrl: string,
    private readonly serviceToken: string,
    private readonly timeoutMs = 5000,
  ) {}

  protected async request<T>(method: 'GET' | 'POST' | 'PATCH', path: string, body?: unknown): Promise<T> {
    const url = `${this.baseUrl.replace(/\/$/, '')}${path}`;
    let res: Response;
    try {
      res = await fetch(url, {
        method,
        headers: {
          'content-type': 'application/json',
          [SERVICE_TOKEN_HEADER]: this.serviceToken,
          [REQUEST_ID_HEADER]: requestContext.get()?.requestId ?? '',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      this.logger.error({ err: error, url }, 'Internal service unreachable');
      throw new DomainError('UPSTREAM_UNAVAILABLE', 'A required service is unavailable. Try again shortly.', HttpStatus.SERVICE_UNAVAILABLE);
    }

    const text = await res.text();
    const data: unknown = text ? JSON.parse(text) : undefined;
    if (!res.ok) {
      const problem = (data ?? {}) as { code?: string; detail?: string; details?: Record<string, unknown> };
      if (res.status >= 500) {
        this.logger.error({ url, status: res.status, problem }, 'Internal service error');
        throw new DomainError('UPSTREAM_ERROR', 'A required service failed. Try again shortly.', HttpStatus.BAD_GATEWAY);
      }
      throw new DomainError(problem.code ?? 'UPSTREAM_REJECTED', problem.detail ?? 'Request rejected', res.status, [], problem.details);
    }
    return data as T;
  }
}
