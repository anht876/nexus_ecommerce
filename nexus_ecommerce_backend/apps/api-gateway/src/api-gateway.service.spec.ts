import { describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import type { GatewayConfigService } from './gateway-config.service.js';
import type { IdentityAuthorizerService } from './identity-authorizer.service.js';
import { ApiGatewayService } from './api-gateway.service.js';

const identityContext = {
  id: 'b9813d71-a36e-473e-9562-e5fc52f90e41',
  sessionId: 'dd1943ea-d946-4e55-91f1-8a354309021e',
  roles: ['BUYER'],
  permissions: ['PROFILE.VIEW'],
};

function makeHarness(userContext: unknown = identityContext) {
  const config = {
    getGatewayInternalSecret: () => 'g'.repeat(40),
    getServiceToServiceToken: () => 's'.repeat(40),
  } as unknown as GatewayConfigService;
  const authorizer = {
    getCurrentContext: vi.fn().mockResolvedValue(userContext),
  } as unknown as IdentityAuthorizerService;
  const gateway = new ApiGatewayService(config, authorizer);
  const forwarded = vi.fn().mockResolvedValue(undefined);
  // This suite targets policy and trust boundaries; HTTP streaming is verified separately by smoke tests.
  (gateway as unknown as { forward: typeof forwarded }).forward = forwarded;
  return { gateway, forwarded, authorizer };
}

function fakeRequest(
  url: string,
  method: string,
  headers: Record<string, unknown> = {},
) {
  return { originalUrl: url, method, headers } as unknown as Request;
}
function fakeResponse() {
  return { setHeader: vi.fn() } as unknown as Response;
}

describe('Gateway request routing and authorization boundary', () => {
  it.each([
    ['GET', '/api/v1/chat/conversations', '/conversations'],
    [
      'POST',
      '/api/v1/chat/conversations/abc/messages/attachments',
      '/conversations/abc/messages/attachments',
    ],
    [
      'GET',
      '/api/v1/chat/conversations/abc/presence',
      '/conversations/abc/presence',
    ],
    [
      'POST',
      '/api/v1/chat/conversations/abc/products',
      '/conversations/abc/products',
    ],
    [
      'POST',
      '/api/v1/chat/conversations/abc/calls/def/signal',
      '/conversations/abc/calls/def/signal',
    ],
  ])(
    'routes %s %s to Chat with live identity context',
    async (method, url, expectedPath) => {
      const h = makeHarness();
      await h.gateway.proxyExternal(
        fakeRequest(url, method, { authorization: 'Bearer valid' }),
        fakeResponse(),
      );
      expect(h.authorizer.getCurrentContext).toHaveBeenCalledOnce();
      expect(h.forwarded).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        'chat',
        expectedPath,
        expect.any(String),
        identityContext,
      );
    },
  );

  it('blocks Chat without a live bearer session', async () => {
    const h = makeHarness();
    vi.mocked(h.authorizer.getCurrentContext).mockRejectedValueOnce(
      new Error('missing bearer token'),
    );
    await expect(
      h.gateway.proxyExternal(
        fakeRequest('/api/v1/chat/conversations', 'GET'),
        fakeResponse(),
      ),
    ).rejects.toThrow('missing bearer token');
    expect(h.forwarded).not.toHaveBeenCalled();
  });

  it('rejects Chat access without Buyer/Seller role', async () => {
    const h = makeHarness({ ...identityContext, roles: ['ADMIN'] });
    await expect(
      h.gateway.proxyExternal(
        fakeRequest('/api/v1/chat/conversations', 'GET', {
          authorization: 'Bearer token',
        }),
        fakeResponse(),
      ),
    ).rejects.toMatchObject({ response: { code: 'INSUFFICIENT_ROLE' } });
    expect(h.forwarded).not.toHaveBeenCalled();
  });

  it('denies missing, unknown and nonconfigured paths before upstream calls', async () => {
    const h = makeHarness();
    for (const path of [
      '/api/v1/chat/conversations/abc/unknown',
      '/api/v1/not-a-service',
      '/api/v0/chat/conversations',
    ]) {
      await expect(
        h.gateway.proxyExternal(
          fakeRequest(path, 'GET', { authorization: 'Bearer token' }),
          fakeResponse(),
        ),
      ).rejects.toThrow();
    }
    expect(h.forwarded).not.toHaveBeenCalled();
  });

  it.each([
    '/api/v1/chat/%2e%2e/conversations',
    '/api/v1/chat/%2fconversations',
    '/api/v1/chat/%5cconversations',
    '/api/v1/chat/%00conversations',
    '/api/v1/chat/../conversations',
  ])('does not allow encoded/traversal route %s', async (path) => {
    const h = makeHarness();
    await expect(
      h.gateway.proxyExternal(
        fakeRequest(path, 'GET', { authorization: 'Bearer token' }),
        fakeResponse(),
      ),
    ).rejects.toThrow();
    expect(h.forwarded).not.toHaveBeenCalled();
  });

  it('forbids untrusted service-to-service callers', async () => {
    const h = makeHarness();
    const path =
      '/internal/v1/identity/internal/service-auth/users/b9813d71-a36e-473e-9562-e5fc52f90e41/chat-profile';
    await expect(
      h.gateway.proxyInternal(
        fakeRequest(path, 'GET', {
          'x-calling-service': 'chat',
          'x-service-token': 'not-a-valid-token',
        }),
        fakeResponse(),
      ),
    ).rejects.toMatchObject({
      response: { code: 'SERVICE_TO_SERVICE_TOKEN_INVALID' },
    });
    expect(h.forwarded).not.toHaveBeenCalled();
  });

  it('allows Commerce rating and shipment internal routes', async () => {
    const h = makeHarness();
    const headers = {
      'x-calling-service': 'commerce',
      'x-service-token': 's'.repeat(40),
      'x-buyer-user-id': identityContext.id,
    };
    await h.gateway.proxyInternal(
      fakeRequest(
        '/internal/v1/identity/internal/service-auth/orders/order-1/rating',
        'GET',
        headers,
      ),
      fakeResponse(),
    );
    await h.gateway.proxyInternal(
      fakeRequest(
        '/internal/v1/fulfillment/internal/shipping/orders/order-1',
        'GET',
        headers,
      ),
      fakeResponse(),
    );
    expect(h.forwarded).toHaveBeenNthCalledWith(
      1,
      expect.anything(),
      expect.anything(),
      'identity',
      '/internal/service-auth/orders/order-1/rating',
      expect.any(String),
      undefined,
      true,
      'commerce',
    );
    expect(h.forwarded).toHaveBeenNthCalledWith(
      2,
      expect.anything(),
      expect.anything(),
      'fulfillment',
      '/internal/shipping/orders/order-1',
      expect.any(String),
      undefined,
      true,
      'commerce',
    );
  });

  it('allows only the defined Chat-to-Identity internal route', async () => {
    const h = makeHarness();
    const headers = {
      'x-calling-service': 'chat',
      'x-service-token': 's'.repeat(40),
    };
    await h.gateway.proxyInternal(
      fakeRequest(
        '/internal/v1/identity/internal/service-auth/users/b9813d71-a36e-473e-9562-e5fc52f90e41/chat-profile',
        'GET',
        headers,
      ),
      fakeResponse(),
    );
    expect(h.forwarded).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      'identity',
      '/internal/service-auth/users/b9813d71-a36e-473e-9562-e5fc52f90e41/chat-profile',
      expect.any(String),
      undefined,
      true,
      'chat',
    );
    await expect(
      h.gateway.proxyInternal(
        fakeRequest('/internal/v1/identity/admin/users', 'GET', headers),
        fakeResponse(),
      ),
    ).rejects.toMatchObject({
      response: { code: 'INTERNAL_CALL_NOT_ALLOWED' },
    });
  });
});
