import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildSendgridPayload,
  emailCredentialsFromEnv,
  mapSendgridResponse,
  SendgridEmailClient,
} from './email-client.js';
import type { ConfigService } from '@nestjs/config';
import { maskEmail, sha256Email } from './email-masking.js';

function configWith(env: Record<string, string>): ConfigService {
  return { get: (key: string) => env[key] } as unknown as ConfigService;
}

describe('emailCredentialsFromEnv', () => {
  it('returns both values when present', () => {
    const credentials = emailCredentialsFromEnv(
      configWith({
        SENDGRID_API_KEY: 'SG.key',
        EMAIL_FROM_ADDRESS: 'no-reply@nexus.local',
      }),
    );
    expect(credentials).toEqual({
      apiKey: 'SG.key',
      fromAddress: 'no-reply@nexus.local',
    });
  });

  it('returns null when either is missing', () => {
    expect(emailCredentialsFromEnv(configWith({}))).toBeNull();
    expect(
      emailCredentialsFromEnv(configWith({ SENDGRID_API_KEY: 'SG.key' })),
    ).toBeNull();
    expect(
      emailCredentialsFromEnv(
        configWith({ EMAIL_FROM_ADDRESS: 'no-reply@nexus.local' }),
      ),
    ).toBeNull();
  });
});

describe('mapSendgridResponse', () => {
  it('maps 202 + X-Message-Id to accepted', () => {
    expect(mapSendgridResponse(202, 'msg-123.filter')).toEqual({
      accepted: true,
      providerMessageId: 'msg-123.filter',
    });
  });

  it('accepts a missing X-Message-Id header', () => {
    expect(mapSendgridResponse(202, null)).toEqual({
      accepted: true,
      providerMessageId: null,
    });
  });

  it.each([
    [401, 'EMAIL_PROVIDER_AUTH'],
    [403, 'EMAIL_PROVIDER_AUTH'],
    [400, 'EMAIL_INVALID_RECIPIENT'],
    [429, 'EMAIL_RATE_LIMITED'],
    [500, 'EMAIL_PROVIDER_UNAVAILABLE'],
    [503, 'EMAIL_PROVIDER_UNAVAILABLE'],
    [418, 'EMAIL_PROVIDER_ERROR'],
  ])('maps status %i to %s', (status, errorCode) => {
    expect(mapSendgridResponse(status, null)).toEqual({
      accepted: false,
      errorCode,
    });
  });
});

describe('buildSendgridPayload', () => {
  it('builds the v3/mail/send body with text and html parts', () => {
    const payload = buildSendgridPayload('from@nexus.local', {
      to: 'user@example.com',
      subject: 'Hello',
      html: '<p>Hi</p>',
      text: 'Hi',
    });
    expect(payload).toEqual({
      personalizations: [{ to: [{ email: 'user@example.com' }] }],
      from: { email: 'from@nexus.local' },
      subject: 'Hello',
      content: [
        { type: 'text/plain', value: 'Hi' },
        { type: 'text/html', value: '<p>Hi</p>' },
      ],
    });
  });
});

describe('maskEmail', () => {
  it('keeps the first local character and the domain', () => {
    expect(maskEmail('nguyen@example.com')).toBe('n*****@example.com');
    expect(maskEmail('a@b.co')).toBe('a*@b.co');
  });

  it('caps the star run at 5', () => {
    expect(maskEmail('verylongusername@example.com')).toBe(
      'v*****@example.com',
    );
  });

  it('fully redacts addresses without a usable local part or domain', () => {
    expect(maskEmail('@example.com')).toBe('[REDACTED]');
    expect(maskEmail('user@')).toBe('[REDACTED]');
    expect(maskEmail('not-an-email')).toBe('[REDACTED]');
  });
});

describe('sha256Email', () => {
  it('is case/whitespace insensitive and 64 hex chars', () => {
    const hash = sha256Email(' User@Example.COM ');
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(sha256Email('user@example.com'));
  });
});

describe('SendgridEmailClient.send', () => {
  const configuredEnv = {
    SENDGRID_API_KEY: 'SG.key',
    EMAIL_FROM_ADDRESS: 'no-reply@nexus.local',
  };
  const message = {
    to: 'user@example.com',
    subject: 'Hello',
    html: '<p>Hi</p>',
    text: 'Hi',
  };

  function fakeResponse(status: number, xMessageId: string | null): Response {
    const headers = new Headers();
    if (xMessageId) headers.set('x-message-id', xMessageId);
    return { status, headers } as unknown as Response;
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('POSTs to SendGrid and maps a 202 to accepted with the message id', async () => {
    const fetchMock = vi.fn(async () => fakeResponse(202, 'sg-msg-9'));
    vi.stubGlobal('fetch', fetchMock);
    const client = new SendgridEmailClient(configWith(configuredEnv));

    const outcome = await client.send(message);

    expect(outcome).toEqual({ accepted: true, providerMessageId: 'sg-msg-9' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe('https://api.sendgrid.com/v3/mail/send');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer SG.key');
    expect(JSON.parse(init.body as string)).toEqual(
      buildSendgridPayload('no-reply@nexus.local', message),
    );
  });

  it('honors a SENDGRID_BASE_URL override', async () => {
    const fetchMock = vi.fn(async () => fakeResponse(202, 'id'));
    vi.stubGlobal('fetch', fetchMock);
    const client = new SendgridEmailClient(
      configWith({ ...configuredEnv, SENDGRID_BASE_URL: 'https://stub.local' }),
    );

    await client.send(message);

    expect((fetchMock.mock.calls[0] as unknown[])[0]).toBe(
      'https://stub.local/v3/mail/send',
    );
  });

  it('maps a provider error status to its normalized code', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => fakeResponse(429, null)),
    );
    const client = new SendgridEmailClient(configWith(configuredEnv));
    expect(await client.send(message)).toEqual({
      accepted: false,
      errorCode: 'EMAIL_RATE_LIMITED',
    });
  });

  it('returns EMAIL_NOT_CONFIGURED without calling the network', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const client = new SendgridEmailClient(configWith({}));
    expect(await client.send(message)).toEqual({
      accepted: false,
      errorCode: 'EMAIL_NOT_CONFIGURED',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('treats a transport throw as transient EMAIL_PROVIDER_UNAVAILABLE', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('connect ECONNREFUSED https://api.sendgrid.com');
      }),
    );
    const client = new SendgridEmailClient(configWith(configuredEnv));
    expect(await client.send(message)).toEqual({
      accepted: false,
      errorCode: 'EMAIL_PROVIDER_UNAVAILABLE',
    });
  });
});
