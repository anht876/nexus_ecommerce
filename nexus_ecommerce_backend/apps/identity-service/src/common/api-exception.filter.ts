import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<{
      headers?: Record<string, string>;
      requestId?: string;
      method?: string;
      url?: string;
      path?: string;
    }>();
    const response = http.getResponse();
    const suppliedRequestId = request.headers?.['x-request-id'];
    const candidateRequestId = suppliedRequestId || request.requestId;
    const requestId =
      typeof candidateRequestId === 'string' &&
      /^[A-Za-z0-9._:-]{1,128}$/.test(candidateRequestId)
        ? candidateRequestId
        : randomUUID();
    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;
    const raw =
      exception instanceof HttpException ? exception.getResponse() : undefined;
    let code =
      status === 401
        ? 'UNAUTHORIZED'
        : status === 403
          ? 'FORBIDDEN'
          : status === 404
            ? 'NOT_FOUND'
            : status === 409
              ? 'CONFLICT'
              : status === 400
                ? 'BAD_REQUEST'
                : 'INTERNAL_SERVER_ERROR';
    let message = status >= 500 ? 'Internal server error' : 'Request failed';
    if (status < 500 && typeof raw === 'string') message = raw;
    else if (raw && typeof raw === 'object') {
      const body = raw as Record<string, unknown>;
      if (status < 500 && typeof body.message === 'string') {
        message = body.message;
      } else if (status < 500 && Array.isArray(body.message)) {
        message = body.message.join('; ');
      }
      if (status < 500 && typeof body.code === 'string') {
        code = body.code;
      }
    }
    if (status >= 500) {
      let safePath = request.path || '/';
      if (!request.path) {
        try {
          safePath = new URL(request.url || '/', 'http://identity.local')
            .pathname;
        } catch {
          safePath = '/';
        }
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
    response
      .status(status)
      .json({ data: null, meta: { requestId }, error: { code, message } });
  }
}
