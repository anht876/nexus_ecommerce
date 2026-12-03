import { describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import type { DeviceTokensService } from '../../device-tokens/device-tokens.service.js';
import { classifyDeliveryErrorCode } from '../delivery-error-classifier.js';
import type {
  ChannelSendRequest,
  ChannelTarget,
} from '../channel-adapter.interface.js';
import {
  FCM_MULTICAST_LIMIT,
  type FcmClient,
  type FcmMessage,
  type FcmTokenResult,
} from './fcm-client.js';
import { PushChannelAdapter, chunkTargets } from './push-adapter.js';

const FCM_ENV = {
  FCM_PROJECT_ID: 'nexus-demo',
  FCM_CLIENT_EMAIL: 'firebase-adminsdk@nexus-demo.iam.gserviceaccount.com',
  FCM_PRIVATE_KEY:
    '-----BEGIN PRIVATE KEY-----\\nABC\\n-----END PRIVATE KEY-----',
};

const USER_ID = 'aaaaaaaa-1111-4111-8111-111111111111';

function buildConfig(env: Record<string, string> = FCM_ENV): ConfigService {
  return { get: (key: string) => env[key] } as unknown as ConfigService;
}

function target(id: string, sha: string): ChannelTarget {
  return { id, correlationKey: sha, value: `raw-token-${sha}` };
}

function request(
  targets: ChannelTarget[],
  overrides: Partial<ChannelSendRequest> = {},
): ChannelSendRequest {
  return {
    notificationId: 'n-1',
    userId: USER_ID,
    notificationType: 'AUCTION_WON',
    content: 'You won the auction',
    title: null,
    traceId: 'trace-1',
    targets,
    ...overrides,
  };
}

interface MulticastCall {
  tokens: string[];
  message: FcmMessage;
}

function buildAdapter(options: {
  env?: Record<string, string>;
  respond?: (tokens: readonly string[]) => FcmTokenResult[];
  throwError?: unknown;
}) {
  const calls: MulticastCall[] = [];
  const fcm: FcmClient = {
    sendMulticast: vi.fn(
      async (tokens: readonly string[], message: FcmMessage) => {
        calls.push({ tokens: [...tokens], message });
        if (options.throwError) throw options.throwError;
        return (
          options.respond?.(tokens) ?? tokens.map(() => ({ success: true }))
        );
      },
    ),
  };
  const removeBySha256Many = vi.fn(async () => 0);
  const deviceTokens = { removeBySha256Many } as unknown as DeviceTokensService;
  const adapter = new PushChannelAdapter(
    fcm,
    buildConfig(options.env ?? FCM_ENV),
    deviceTokens,
  );
  return { adapter, calls, removeBySha256Many };
}

describe('PushChannelAdapter', () => {
  it('reports PUSH_NO_DEVICES without calling FCM when there are no targets', async () => {
    const { adapter, calls } = buildAdapter({});
    const result = await adapter.send(request([]));
    expect(result).toEqual({ deviceResults: [], errorCode: 'PUSH_NO_DEVICES' });
    expect(calls).toHaveLength(0);
  });

  it('reports PUSH_NOT_CONFIGURED without calling FCM when env is missing', async () => {
    const { adapter, calls } = buildAdapter({ env: {} });
    const result = await adapter.send(request([target('d1', 'sha-1')]));
    expect(result).toEqual({
      deviceResults: [],
      errorCode: 'PUSH_NOT_CONFIGURED',
    });
    expect(calls).toHaveLength(0);
  });

  it('builds the FCM message with type fallback title and safe data', async () => {
    const { adapter, calls } = buildAdapter({});
    await adapter.send(request([target('d1', 'sha-1')]));
    expect(calls[0].message).toEqual({
      title: 'AUCTION_WON',
      body: 'You won the auction',
      data: { notificationId: 'n-1', type: 'AUCTION_WON', traceId: 'trace-1' },
    });
    expect(calls[0].tokens).toEqual(['raw-token-sha-1']);
  });

  it('prefers an explicit title when provided', async () => {
    const { adapter, calls } = buildAdapter({});
    await adapter.send(
      request([target('d1', 'sha-1')], { title: 'Auction won!' }),
    );
    expect(calls[0].message.title).toBe('Auction won!');
  });

  it('omits traceId from data when null', async () => {
    const { adapter, calls } = buildAdapter({});
    await adapter.send(request([target('d1', 'sha-1')], { traceId: null }));
    expect(calls[0].message.data).not.toHaveProperty('traceId');
  });

  it('maps all-success responses to SENT results and removes nothing', async () => {
    const { adapter, removeBySha256Many } = buildAdapter({});
    const result = await adapter.send(
      request([target('d1', 'sha-1'), target('d2', 'sha-2')]),
    );
    expect(result.errorCode).toBeNull();
    expect(result.deviceResults).toEqual([
      {
        targetId: 'd1',
        correlationKey: 'sha-1',
        status: 'SENT',
        errorCode: null,
      },
      {
        targetId: 'd2',
        correlationKey: 'sha-2',
        status: 'SENT',
        errorCode: null,
      },
    ]);
    expect(removeBySha256Many).not.toHaveBeenCalled();
  });

  it('removes ONLY the token confirmed unregistered, keeps the sent one', async () => {
    const { adapter, removeBySha256Many } = buildAdapter({
      respond: (tokens) =>
        tokens.map((token) =>
          token === 'raw-token-sha-dead'
            ? {
                success: false,
                errorCode: 'messaging/registration-token-not-registered',
              }
            : { success: true },
        ),
    });

    const result = await adapter.send(
      request([target('d1', 'sha-ok'), target('d2', 'sha-dead')]),
    );

    expect(result.deviceResults).toEqual([
      {
        targetId: 'd1',
        correlationKey: 'sha-ok',
        status: 'SENT',
        errorCode: null,
      },
      {
        targetId: 'd2',
        correlationKey: 'sha-dead',
        status: 'FAILED',
        errorCode: 'UNREGISTERED',
      },
    ]);
    expect(removeBySha256Many).toHaveBeenCalledWith(['sha-dead']);
  });

  it('removes tokens confirmed invalid via messaging/invalid-registration-token', async () => {
    const { adapter, removeBySha256Many } = buildAdapter({
      respond: () => [
        { success: false, errorCode: 'messaging/invalid-registration-token' },
      ],
    });

    const result = await adapter.send(request([target('d1', 'sha-bad')]));

    expect(result.deviceResults[0].errorCode).toBe(
      'INVALID_REGISTRATION_TOKEN',
    );
    expect(removeBySha256Many).toHaveBeenCalledWith(['sha-bad']);
  });

  it.each([
    ['messaging/invalid-argument', 'INVALID_ARGUMENT'],
    ['messaging/sender-id-mismatch', 'SENDER_ID_MISMATCH'],
    ['messaging/third-party-auth-error', 'THIRD_PARTY_AUTH_ERROR'],
  ])(
    'keeps tokens on %s (server-side problem, not token death)',
    async (raw, normalized) => {
      const { adapter, removeBySha256Many } = buildAdapter({
        respond: () => [{ success: false, errorCode: raw }],
      });

      const result = await adapter.send(request([target('d1', 'sha-1')]));

      expect(result.deviceResults[0]).toMatchObject({
        status: 'FAILED',
        errorCode: normalized,
      });
      expect(removeBySha256Many).not.toHaveBeenCalled();
    },
  );

  it('classifies provider outages as transient and keeps tokens', async () => {
    const { adapter, removeBySha256Many } = buildAdapter({
      respond: () => [{ success: false, errorCode: 'messaging/unavailable' }],
    });

    const result = await adapter.send(request([target('d1', 'sha-1')]));

    expect(result.deviceResults[0].errorCode).toBe('UNAVAILABLE');
    expect(classifyDeliveryErrorCode('UNAVAILABLE')).toBe('transient');
    expect(removeBySha256Many).not.toHaveBeenCalled();
  });

  it('maps unknown or missing per-token errors to FCM_ERROR failures', async () => {
    const { adapter } = buildAdapter({
      respond: () => [
        { success: false, errorCode: 'messaging/brand-new-failure' },
        { success: false },
      ],
    });

    const result = await adapter.send(
      request([target('d1', 'sha-1'), target('d2', 'sha-2')]),
    );

    expect(result.deviceResults.map((entry) => entry.errorCode)).toEqual([
      'FCM_ERROR',
      'FCM_ERROR',
    ]);
  });

  it('treats a short response array as failures for the missing entries', async () => {
    const { adapter } = buildAdapter({ respond: () => [{ success: true }] });

    const result = await adapter.send(
      request([target('d1', 'sha-1'), target('d2', 'sha-2')]),
    );

    expect(result.deviceResults[1]).toMatchObject({
      status: 'FAILED',
      errorCode: 'FCM_ERROR',
    });
  });

  it('chunks large device sets at the 500-token multicast limit', async () => {
    const { adapter, calls } = buildAdapter({});
    const targets = Array.from({ length: 1200 }, (_, index) =>
      target(`d${index}`, `sha-${index}`),
    );

    const result = await adapter.send(request(targets));

    expect(calls.map((call) => call.tokens.length)).toEqual([500, 500, 200]);
    expect(result.deviceResults).toHaveLength(1200);
    // Order and correlation are preserved across chunks.
    expect(result.deviceResults[0].correlationKey).toBe('sha-0');
    expect(result.deviceResults[699].correlationKey).toBe('sha-699');
    expect(result.deviceResults[1199].correlationKey).toBe('sha-1199');
  });

  it('deduplicates dead-token removal across chunks', async () => {
    const { adapter, removeBySha256Many } = buildAdapter({
      respond: () => [
        {
          success: false,
          errorCode: 'messaging/registration-token-not-registered',
        },
      ],
    });
    // Two targets with the SAME sha (defensive: cannot happen via UNIQUE,
    // but removal must still be a single set-based call).
    await adapter.send(request([target('d1', 'sha-x'), target('d2', 'sha-x')]));
    expect(removeBySha256Many).toHaveBeenCalledWith(['sha-x']);
  });

  it('propagates unexpected client failures to the dispatcher', async () => {
    const boom = new Error('socket hang up');
    const { adapter } = buildAdapter({ throwError: boom });
    await expect(adapter.send(request([target('d1', 'sha-1')]))).rejects.toBe(
      boom,
    );
  });
});

describe('chunkTargets', () => {
  it('returns no chunks for an empty list', () => {
    expect(chunkTargets([], FCM_MULTICAST_LIMIT)).toEqual([]);
  });

  it('keeps a smaller list as one chunk', () => {
    const targets = [target('d1', 'sha-1')];
    expect(chunkTargets(targets, 500)).toEqual([targets]);
  });

  it('splits exact multiples without an empty trailing chunk', () => {
    const targets = Array.from({ length: 4 }, (_, index) =>
      target(`d${index}`, `s${index}`),
    );
    const chunks = chunkTargets(targets, 2);
    expect(chunks.map((chunk) => chunk.length)).toEqual([2, 2]);
  });
});
