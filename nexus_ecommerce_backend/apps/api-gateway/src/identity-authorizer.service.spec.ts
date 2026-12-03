import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GatewayConfigService } from './gateway-config.service.js';
import { IdentityAuthorizerService } from './identity-authorizer.service.js';

const goodContext = {
  id: 'b9813d71-a36e-473e-9562-e5fc52f90e41',
  sessionId: 'cc1943ea-d946-4e55-91f1-8a354309021e',
  roles: ['BUYER'],
  permissions: ['PROFILE.VIEW'],
};

function harness(secret?: string) {
  const config = {
    getGatewayInternalSecret: () => secret ?? 'x'.repeat(40),
    getBaseUrl: () => 'http://127.0.0.1:3101',
    getTimeoutMs: () => 5000,
  } as unknown as GatewayConfigService;
  return new IdentityAuthorizerService(config);
}

function mockResponse(status: number, body: unknown) {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: vi.fn().mockResolvedValue(body),
  };
}

const previousFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = previousFetch;
  vi.restoreAllMocks();
});

describe('Gateway live Identity authorization', () => {
  it.each([
    undefined,
    '',
    'Basic abc',
    'jwt-without-prefix',
    'Bearer ',
    'Bearer token extra',
    'Bearer token ',
  ])(
    'rejects unauthenticated header %s without contacting Identity',
    async (header) => {
      const fetchMock = vi.fn();
      globalThis.fetch = fetchMock as typeof fetch;
      await expect(
        harness().getCurrentContextFromAuthorization(header),
      ).rejects.toMatchObject({
        response: { code: 'AUTH_TOKEN_REQUIRED' },
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it('fails closed when internal key is too short', async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as typeof fetch;
    await expect(
      harness('short').getCurrentContextFromAuthorization('Bearer token'),
    ).rejects.toMatchObject({
      response: { code: 'GATEWAY_AUTH_CONFIGURATION_INVALID' },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('passes internal key, request ID and session-touch flag to Identity', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(mockResponse(200, { data: { user: goodContext } }));
    globalThis.fetch = fetchMock as typeof fetch;
    await expect(
      harness().getCurrentContextFromAuthorization(
        'Bearer token',
        'req-abc',
        false,
      ),
    ).resolves.toEqual(goodContext);
    expect(fetchMock).toHaveBeenCalledWith(
      new URL('http://127.0.0.1:3101/api/v1/internal/auth/context'),
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({
          authorization: 'Bearer token',
          'x-request-id': 'req-abc',
          'x-gateway-session-touch': 'false',
          'x-gateway-internal-key': 'x'.repeat(40),
        }),
      }),
    );
  });

  it('accepts a direct context response and rejects malformed claims', async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        mockResponse(200, { data: goodContext }),
      ) as typeof fetch;
    await expect(
      harness().getCurrentContextFromAuthorization('Bearer token'),
    ).resolves.toEqual(goodContext);
    globalThis.fetch = vi
      .fn()
      .mockResolvedValue(
        mockResponse(200, { data: { id: goodContext.id, roles: 'BUYER' } }),
      ) as typeof fetch;
    await expect(
      harness().getCurrentContextFromAuthorization('Bearer token'),
    ).rejects.toMatchObject({
      response: { code: 'IDENTITY_CONTEXT_INVALID' },
    });
    for (const invalid of [
      { ...goodContext, sessionId: undefined },
      { ...goodContext, sessionId: '' },
      { ...goodContext, id: '' },
      { ...goodContext, roles: [123] },
      { ...goodContext, permissions: [null] },
    ]) {
      globalThis.fetch = vi
        .fn()
        .mockResolvedValue(
          mockResponse(200, { data: invalid }),
        ) as typeof fetch;
      await expect(
        harness().getCurrentContextFromAuthorization('Bearer token'),
      ).rejects.toMatchObject({
        response: { code: 'IDENTITY_CONTEXT_INVALID' },
      });
    }
  });

  it.each([
    [401, 'AUTH_TOKEN_INVALID'],
    [403, 'GATEWAY_IDENTITY_AUTH_FAILED'],
    [500, 'IDENTITY_AUTHORIZATION_FAILED'],
  ])('maps HTTP %i to fail-closed %s', async (status, code) => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValue(mockResponse(status, null)) as typeof fetch;
    await expect(
      harness().getCurrentContextFromAuthorization('Bearer token'),
    ).rejects.toMatchObject({
      response: { code },
    });
  });

  it('fails closed if Identity is unreachable or returns invalid JSON', async () => {
    globalThis.fetch = vi
      .fn()
      .mockRejectedValueOnce(new Error('ECONNREFUSED')) as typeof fetch;
    await expect(
      harness().getCurrentContextFromAuthorization('Bearer token'),
    ).rejects.toMatchObject({
      response: { code: 'IDENTITY_AUTHORIZATION_UNAVAILABLE' },
    });
    globalThis.fetch = vi
      .fn()
      .mockResolvedValue(mockResponse(200, null)) as typeof fetch;
    await expect(
      harness().getCurrentContextFromAuthorization('Bearer token'),
    ).rejects.toMatchObject({
      response: { code: 'IDENTITY_CONTEXT_INVALID' },
    });
    for (const invalid of [
      { ...goodContext, sessionId: undefined },
      { ...goodContext, sessionId: '' },
      { ...goodContext, id: '' },
      { ...goodContext, roles: [123] },
      { ...goodContext, permissions: [null] },
    ]) {
      globalThis.fetch = vi
        .fn()
        .mockResolvedValue(
          mockResponse(200, { data: invalid }),
        ) as typeof fetch;
      await expect(
        harness().getCurrentContextFromAuthorization('Bearer token'),
      ).rejects.toMatchObject({
        response: { code: 'IDENTITY_CONTEXT_INVALID' },
      });
    }
  });
});
