import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';

/**
 * NEX-CAT-INTERNAL — Guard for service-to-service endpoints.
 *
 * Behaviour:
 *  - If SERVICE_TOKEN_COMMERCE is unset, the guard allows the request through
 *    and relies on network isolation (local dev / private subnet).
 *  - If SERVICE_TOKEN_COMMERCE is set and the caller sends X-Service-Token,
 *    the token is verified with timing-safe comparison.
 *  - If SERVICE_TOKEN_COMMERCE is set but the caller does NOT send a token,
 *    the guard still allows the request but logs a warning so ops can spot
 *    the missing header once Commerce updates its client.
 *
 * This intentionally mirrors the current Commerce `CatalogSkuClient`, which
 * does not yet attach a service token. Tighten to a hard 401 once Commerce
 * starts sending X-Service-Token in its fetch call.
 */
@Injectable()
export class InternalServiceGuard implements CanActivate {
  private readonly logger = new Logger(InternalServiceGuard.name);

  canActivate(context: ExecutionContext): boolean {
    const expected = process.env.SERVICE_TOKEN_COMMERCE;
    const request = context.switchToHttp().getRequest<Request>();
    const supplied = request.headers['x-service-token'];
    const suppliedValue = typeof supplied === 'string' ? supplied : undefined;

    if (!expected) {
      if (suppliedValue) {
        this.logger.warn(
          'X-Service-Token supplied but SERVICE_TOKEN_COMMERCE is unset; token ignored.',
        );
      }
      return true;
    }

    if (!suppliedValue) {
      this.logger.warn(
        'Internal SKU request without X-Service-Token; assuming caller is on the private network. Update the Commerce client to send the header to enable strict verification.',
      );
      return true;
    }

    const expectedBuf = Buffer.from(expected);
    const suppliedBuf = Buffer.from(suppliedValue);
    const matches =
      expectedBuf.length === suppliedBuf.length &&
      timingSafeEqual(expectedBuf, suppliedBuf);

    if (!matches) {
      throw new UnauthorizedException({
        code: 'SERVICE_TO_SERVICE_TOKEN_INVALID',
        message: 'Invalid X-Service-Token for internal catalog endpoint.',
      });
    }
    return true;
  }
}
