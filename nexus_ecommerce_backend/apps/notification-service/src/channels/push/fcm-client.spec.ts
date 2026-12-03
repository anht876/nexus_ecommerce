import { describe, expect, it } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import {
  FCM_MULTICAST_LIMIT,
  FirebaseAdminFcmClient,
  fcmCredentialsFromEnv,
  mapMulticastResponses,
} from './fcm-client.js';

function buildConfig(env: Record<string, string> = {}): ConfigService {
  return { get: (key: string) => env[key] } as unknown as ConfigService;
}

const FULL_ENV = {
  FCM_PROJECT_ID: 'nexus-demo',
  FCM_CLIENT_EMAIL: 'firebase-adminsdk@nexus-demo.iam.gserviceaccount.com',
  FCM_PRIVATE_KEY:
    '-----BEGIN PRIVATE KEY-----\\nABC\\n-----END PRIVATE KEY-----\\n',
};

describe('fcmCredentialsFromEnv', () => {
  it('returns the triple when every variable is set, unescaping \\n', () => {
    const credentials = fcmCredentialsFromEnv(buildConfig(FULL_ENV));
    expect(credentials).toEqual({
      projectId: 'nexus-demo',
      clientEmail: FULL_ENV.FCM_CLIENT_EMAIL,
      privateKey:
        '-----BEGIN PRIVATE KEY-----\nABC\n-----END PRIVATE KEY-----\n',
    });
  });

  it.each([['FCM_PROJECT_ID'], ['FCM_CLIENT_EMAIL'], ['FCM_PRIVATE_KEY']])(
    'returns null when %s is missing',
    (missing) => {
      const env = { ...FULL_ENV };
      delete env[missing];
      expect(fcmCredentialsFromEnv(buildConfig(env))).toBeNull();
    },
  );
});

describe('mapMulticastResponses', () => {
  it('keeps one result per response, in order', () => {
    const mapped = mapMulticastResponses([
      { success: true, messageId: 'projects/x/messages/1' },
      {
        success: false,
        error: { code: 'messaging/registration-token-not-registered' },
      },
      { success: false },
    ]);
    expect(mapped).toEqual([
      { success: true },
      {
        success: false,
        errorCode: 'messaging/registration-token-not-registered',
      },
      { success: false, errorCode: undefined },
    ]);
  });
});

describe('FirebaseAdminFcmClient guards', () => {
  // These paths run BEFORE any firebase-admin initialization, so they are
  // safe to unit-test without credentials or network.

  it('returns [] for an empty token list without initializing', async () => {
    const client = new FirebaseAdminFcmClient(buildConfig({}));
    await expect(
      client.sendMulticast([], { title: 't', body: 'b' }),
    ).resolves.toEqual([]);
  });

  it('refuses more than the multicast limit (caller must chunk)', async () => {
    const client = new FirebaseAdminFcmClient(buildConfig({}));
    const tokens = Array.from(
      { length: FCM_MULTICAST_LIMIT + 1 },
      (_, index) => `token-${index}`,
    );
    await expect(
      client.sendMulticast(tokens, { title: 't', body: 'b' }),
    ).rejects.toThrow(/at most 500/);
  });

  it('fails with a clear message when credentials are absent', async () => {
    const client = new FirebaseAdminFcmClient(buildConfig({}));
    await expect(
      client.sendMulticast(['token-1'], { title: 't', body: 'b' }),
    ).rejects.toThrow(/FCM is not configured/);
  });
});
