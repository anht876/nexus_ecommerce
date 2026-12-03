import {
  type ArgumentsHost,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { ApiExceptionFilter } from './api-exception.filter.js';

interface ResponseStub {
  status: ReturnType<typeof vi.fn>;
  json: ReturnType<typeof vi.fn>;
}

function makeHost(headers: Record<string, string> = {}): {
  host: ArgumentsHost;
  response: ResponseStub;
} {
  const response: ResponseStub = {
    status: vi.fn(() => response),
    json: vi.fn(),
  };
  const host = {
    switchToHttp: () => ({
      getRequest: () => ({ headers, method: 'GET', url: '/event-logs' }),
      getResponse: () => response,
    }),
  } as unknown as ArgumentsHost;
  return { host, response };
}

describe('ApiExceptionFilter', () => {
  it('maps 401 with the UNAUTHORIZED code', () => {
    const filter = new ApiExceptionFilter();
    const { host, response } = makeHost();
    filter.catch(
      new UnauthorizedException({
        code: 'AUTH_TOKEN_REQUIRED',
        message: 'A Bearer access token is required.',
      }),
      host,
    );
    expect(response.status).toHaveBeenCalledWith(401);
    expect(response.json).toHaveBeenCalledWith({
      data: null,
      meta: { requestId: expect.any(String) },
      error: {
        code: 'AUTH_TOKEN_REQUIRED',
        message: 'A Bearer access token is required.',
      },
    });
  });

  it('maps 403 and keeps the details payload', () => {
    const filter = new ApiExceptionFilter();
    const { host, response } = makeHost();
    filter.catch(
      new ForbiddenException({
        code: 'INSUFFICIENT_PRIVILEGES',
        message: 'You do not have permission to perform this action.',
        details: { required: ['EVENT_LOG.VIEW'] },
      }),
      host,
    );
    expect(response.status).toHaveBeenCalledWith(403);
    const body = response.json.mock.calls[0][0] as {
      error: { code: string; details: { required: string[] } };
    };
    expect(body.error.code).toBe('INSUFFICIENT_PRIVILEGES');
    expect(body.error.details.required).toEqual(['EVENT_LOG.VIEW']);
  });

  it('maps 404 with the NOT_FOUND fallback code', () => {
    const filter = new ApiExceptionFilter();
    const { host, response } = makeHost();
    filter.catch(new NotFoundException('Event log "x" not found.'), host);
    expect(response.status).toHaveBeenCalledWith(404);
    const body = response.json.mock.calls[0][0] as {
      error: { code: string; message: string };
    };
    expect(body.error.code).toBe('NOT_FOUND');
    expect(body.error.message).toBe('Event log "x" not found.');
  });

  it('joins class-validator array messages for 400', () => {
    const filter = new ApiExceptionFilter();
    const { host, response } = makeHost();
    filter.catch(
      new BadRequestException({
        message: ['page must not be less than 1', 'limit must be an integer'],
        error: 'Bad Request',
      }),
      host,
    );
    expect(response.status).toHaveBeenCalledWith(400);
    const body = response.json.mock.calls[0][0] as {
      error: { code: string; message: string };
    };
    expect(body.error.code).toBe('BAD_REQUEST');
    expect(body.error.message).toBe(
      'page must not be less than 1; limit must be an integer',
    );
  });

  it('maps unknown exceptions to 500 without leaking internals', () => {
    const filter = new ApiExceptionFilter();
    const { host, response } = makeHost();
    filter.catch(new Error('password=hunter2 connection failed'), host);
    expect(response.status).toHaveBeenCalledWith(500);
    const body = response.json.mock.calls[0][0] as {
      error: { code: string; message: string };
    };
    expect(body.error.code).toBe('INTERNAL_SERVER_ERROR');
    expect(body.error.message).toBe('Internal server error');
  });

  it('propagates the inbound x-request-id header', () => {
    const filter = new ApiExceptionFilter();
    const { host, response } = makeHost({ 'x-request-id': 'req-7' });
    filter.catch(new NotFoundException(), host);
    const body = response.json.mock.calls[0][0] as {
      meta: { requestId: string };
    };
    expect(body.meta.requestId).toBe('req-7');
  });
});
