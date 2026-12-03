import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { map, type Observable } from 'rxjs';

@Injectable()
export class ApiResponseInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<{
      headers?: Record<string, string | string[] | undefined>;
      requestId?: string;
    }>();
    const supplied = request.headers?.['x-request-id'];
    const requestId =
      typeof supplied === 'string' && /^[A-Za-z0-9._:-]{1,128}$/.test(supplied)
        ? supplied
        : request.requestId || randomUUID();
    return next.handle().pipe(
      map((result: unknown) => {
        if (
          result &&
          typeof result === 'object' &&
          'data' in result &&
          'meta' in result &&
          'error' in result
        ) {
          return result;
        }
        return { data: result ?? null, meta: { requestId }, error: null };
      }),
    );
  }
}
