import { type CallHandler, ExecutionContext } from '@nestjs/common';
import { lastValueFrom, of } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { ApiResponseInterceptor } from './api-response.interceptor.js';

function makeContext(headers: Record<string, string> = {}): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ headers }) }),
  } as unknown as ExecutionContext;
}

function makeHandler(result: unknown): CallHandler {
  return { handle: () => of(result) };
}

describe('ApiResponseInterceptor', () => {
  it('wraps a plain result in the { data, meta, error } envelope', async () => {
    const interceptor = new ApiResponseInterceptor();
    const wrapped = await lastValueFrom(
      interceptor.intercept(makeContext(), makeHandler({ ok: 1 })),
    );
    expect(wrapped).toEqual({
      data: { ok: 1 },
      meta: { requestId: expect.any(String) },
      error: null,
    });
  });

  it('reuses the inbound x-request-id header', async () => {
    const interceptor = new ApiResponseInterceptor();
    const wrapped = (await lastValueFrom(
      interceptor.intercept(
        makeContext({ 'x-request-id': 'req-42' }),
        makeHandler(null),
      ),
    )) as { data: null; meta: { requestId: string } };
    expect(wrapped.data).toBeNull();
    expect(wrapped.meta.requestId).toBe('req-42');
  });

  it('passes through an already-enveloped result untouched', async () => {
    const interceptor = new ApiResponseInterceptor();
    const enveloped = { data: 1, meta: {}, error: null };
    const wrapped = await lastValueFrom(
      interceptor.intercept(makeContext(), makeHandler(enveloped)),
    );
    expect(wrapped).toBe(enveloped);
  });
});
