import {
  ArgumentsHost,
  BadRequestException,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { DomainError, FieldError } from './errors';

/**
 * Converts every error into one consistent JSON shape (RFC 7807 "problem details"):
 * { type, title, status, code, detail, errors[], traceId }
 * Unexpected errors are logged in full but never leak internals to the client.
 */
@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger('ProblemDetails');

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request & { id?: string }>();
    const res = ctx.getResponse<Response>();
    const traceId = req.id;

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = 'INTERNAL_ERROR';
    let detail = 'Something went wrong. Please try again.';
    let errors: FieldError[] = [];
    let details: Record<string, unknown> | undefined;

    if (exception instanceof DomainError) {
      status = exception.status;
      code = exception.code;
      detail = exception.message;
      errors = exception.errors;
      details = exception.details;
    } else if (exception instanceof BadRequestException) {
      status = HttpStatus.BAD_REQUEST;
      code = 'VALIDATION_FAILED';
      detail = 'Some fields are invalid';
      const body = exception.getResponse() as { message?: unknown };
      const messages = Array.isArray(body.message) ? body.message : [String(body.message ?? '')];
      errors = messages.map((m: unknown) => {
        const text = String(m);
        return { field: text.split(' ')[0] ?? '', message: text };
      });
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      code = HttpStatus[status] ?? 'HTTP_ERROR';
      detail = exception.message;
    } else if (isDuplicateKeyError(exception)) {
      status = HttpStatus.CONFLICT;
      code = 'DUPLICATE';
      detail = 'A record with the same unique value already exists';
    } else {
      this.logger.error({ err: exception, traceId }, 'Unhandled error');
    }

    res
      .status(status)
      .type('application/problem+json')
      .json({
        type: `https://halkhata.app/problems/${code.toLowerCase().replace(/_/g, '-')}`,
        title: HttpStatus[status] ?? 'Error',
        status,
        code,
        detail,
        errors,
        ...(details ? { details } : {}),
        traceId,
      });
  }
}

function isDuplicateKeyError(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { code?: unknown }).code === 11000;
}
