import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChatRealtimePublisher } from './chat-realtime.publisher.js';

function makePublisher(values: Record<string, string | undefined> = {}) {
  const config = {
    get: vi.fn((key: string) => values[key]),
  };
  return {
    publisher: new ChatRealtimePublisher(config as never),
    config,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('ChatRealtimePublisher presence lookup', () => {
  it('requests the Gateway protected presence endpoint with the Chat service token', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        online: false,
        lastActiveAt: '2026-11-22T04:30:00.000Z',
      }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const { publisher } = makePublisher({
      SERVICE_TOKEN_CHAT: 'x'.repeat(48),
      GATEWAY_INTERNAL_BASE_URL: 'http://localhost:3000/',
      GATEWAY_INTERNAL_TIMEOUT_MS: '1200',
    });

    const result = await publisher.getPresence(
      '11111111-1111-4111-a111-111111111111',
    );

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3000/internal/v1/realtime/presence/11111111-1111-4111-a111-111111111111',
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({
          'x-calling-service': 'chat',
          'x-service-token': 'x'.repeat(48),
        }),
      }),
    );
    expect(result).toEqual({
      online: false,
      lastActiveAt: '2026-11-22T04:30:00.000Z',
    });
  });

  it('returns null when the service token is missing instead of making an unauthenticated request', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { publisher } = makePublisher({
      GATEWAY_INTERNAL_BASE_URL: 'http://localhost:3000',
    });

    await expect(
      publisher.getPresence('11111111-1111-4111-a111-111111111111'),
    ).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('treats malformed or unavailable Gateway presence as unknown', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ online: 'false', lastActiveAt: 'not-a-date' }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const { publisher } = makePublisher({ SERVICE_TOKEN_CHAT: 'x'.repeat(48) });

    await expect(
      publisher.getPresence('11111111-1111-4111-a111-111111111111'),
    ).resolves.toBeNull();
  });

  it('does not throw when Gateway cannot be reached', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValue(new Error('connection refused'));
    vi.stubGlobal('fetch', fetchMock);
    const { publisher } = makePublisher({ SERVICE_TOKEN_CHAT: 'x'.repeat(48) });

    await expect(
      publisher.getPresence('11111111-1111-4111-a111-111111111111'),
    ).resolves.toBeNull();
  });
});

describe('ChatRealtimePublisher realtime rejection logging', () => {
  it('logs only the error code and request id for a 400 rejection', async () => {
    const warn = vi
      .spyOn((await import('@nestjs/common')).Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 400,
        json: async () => ({
          error: { code: 'REALTIME_EVENT_INVALID' },
          meta: { requestId: 'gateway-test-123' },
        }),
      }),
    );
    const { publisher } = makePublisher({ SERVICE_TOKEN_CHAT: 'x'.repeat(48) });
    await publisher.publish('chat.call.missed', { callId: 'call-1' }, [
      'user-1',
    ]);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(
        'code=REALTIME_EVENT_INVALID gatewayRequestId=gateway-test-123',
      ),
    );
  });
});
