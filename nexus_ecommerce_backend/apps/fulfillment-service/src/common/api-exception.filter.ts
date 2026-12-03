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
    }>();
    const response = http.getResponse();
    const requestId =
      request.headers?.['x-request-id'] || request.requestId || randomUUID();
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
    if (typeof raw === 'string') message = raw;
    else if (raw && typeof raw === 'object') {
      const body = raw as Record<string, unknown>;
      if (typeof body.message === 'string') message = body.message;
      else if (Array.isArray(body.message)) message = body.message.join('; ');
      if (typeof body.code === 'string') code = body.code;
    }
    if (status >= 500) {
      this.logger.error(
        `${request.method || ''} ${request.url || ''} requestId=${requestId}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }
    const errorBody: Record<string, unknown> = { code, message };
    if (raw && typeof raw === 'object' && 'details' in raw) {
      errorBody.details = (raw as Record<string, unknown>).details;
    }
    response
      .status(status)
      .json({ data: null, meta: { requestId }, error: errorBody });
  }
}
