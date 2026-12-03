import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';

@Catch()
export class GatewayExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GatewayExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const supplied = request.headers['x-request-id'];
    const existingResponseId = response.getHeader('x-request-id');
    const validSupplied =
      typeof supplied === 'string' && /^[A-Za-z0-9._:-]{1,128}$/.test(supplied);
    const validExisting =
      typeof existingResponseId === 'string' &&
      /^[A-Za-z0-9._:-]{1,128}$/.test(existingResponseId);
    const requestId = validSupplied
      ? supplied
      : validExisting
        ? existingResponseId
        : randomUUID();
    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;
    const body =
      exception instanceof HttpException ? exception.getResponse() : null;
    const details =
      body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    const code =
      status >= 500
        ? status === 503
          ? 'SERVICE_UNAVAILABLE'
          : 'INTERNAL_SERVER_ERROR'
        : typeof details.code === 'string'
          ? details.code
          : status === 401
            ? 'UNAUTHORIZED'
            : status === 403
              ? 'FORBIDDEN'
              : status === 404
                ? 'NOT_FOUND'
                : 'REQUEST_FAILED';
    const message =
      status >= 500
        ? 'The request could not be completed.'
        : typeof details.message === 'string'
          ? details.message
          : Array.isArray(details.message)
            ? details.message.join('; ')
            : 'Request failed.';
    if (status >= 500) {
      let safePath = request.path || '/';
      try {
        safePath = new URL(
          request.originalUrl || request.url || '/',
          'http://gateway.local',
        ).pathname;
      } catch {
        // Keep the framework-provided path; never log query values.
      }
      const stackFrames =
        exception instanceof Error && exception.stack
          ? exception.stack.split('\n').slice(1).join('\n')
          : undefined;
      const exceptionType =
        exception instanceof Error ? exception.name : 'UnknownError';
      this.logger.error(
        `requestId=${requestId} method=${request.method || 'UNKNOWN'} path=${safePath} status=${status} code=${code} exceptionType=${exceptionType}`,
        stackFrames,
      );
    }
    const error = {
      code,
      message,
      ...(status < 500 && details.details ? { details: details.details } : {}),
    };
    response.setHeader('x-request-id', requestId);
    response.status(status).json({ data: null, meta: { requestId }, error });
  }
}
