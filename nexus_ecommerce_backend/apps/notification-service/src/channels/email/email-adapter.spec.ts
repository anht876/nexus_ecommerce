import { describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import type { DataSource } from 'typeorm';
import type { ChannelSendRequest } from '../channel-adapter.interface.js';
import type { UserContactsService } from '../../contacts/user-contacts.service.js';
import { EmailChannelAdapter } from './email-adapter.js';
import type { EmailClient, EmailSendOutcome } from './email-client.js';
import type { EmailTemplateService } from './email-template.service.js';
import { TemplateRenderError } from './template-renderer.js';
import { sha256Email } from './email-masking.js';

const NOTIFICATION_ID = 'cccccccc-3333-4333-8333-333333333333';
const USER_ID = 'aaaaaaaa-1111-4111-8111-111111111111';
const DELIVERY_ID = 'dddddddd-7777-4777-8777-777777777777';
const RECIPIENT = 'nguyen@example.com';

function request(
  overrides: Partial<ChannelSendRequest> = {},
): ChannelSendRequest {
  return {
    notificationId: NOTIFICATION_ID,
    userId: USER_ID,
    notificationType: 'AUCTION_ACTIVITY',
    content: 'You were outbid',
    title: null,
    traceId: 'trace-1',
    targets: [],
    ...overrides,
  };
}

function build(options: {
  configured?: boolean;
  email?: string | null;
  outcome?: EmailSendOutcome;
  renderError?: TemplateRenderError;
}) {
  const sendCalls: Array<{ to: string; subject: string }> = [];
  const sqlCalls: Array<{ sql: string; params: unknown[] }> = [];
  const config = {
    get: (key: string) => {
      if (options.configured === false) return undefined;
      if (key === 'SENDGRID_API_KEY') return 'SG.test';
      if (key === 'EMAIL_FROM_ADDRESS') return 'no-reply@nexus.local';
      return undefined;
    },
  } as unknown as ConfigService;
  const db = {
    query: vi.fn(async (sql: string, params: unknown[]) => {
      sqlCalls.push({ sql, params });
      if (/INSERT INTO email_deliveries/.test(sql))
        return [{ id: DELIVERY_ID }];
      return [];
    }),
  } as unknown as DataSource;
  const templates = {
    render: vi.fn(async () => {
      if (options.renderError) throw options.renderError;
      return {
        subject: 'Outbid',
        html: '<p>You were outbid</p>',
        text: 'You were outbid',
        templateKey: 'GENERIC',
        version: 1,
        locale: 'vi',
      };
    }),
  } as unknown as EmailTemplateService;
  const contacts = {
    findEmailByUserId: vi.fn(async () => options.email ?? null),
  } as unknown as UserContactsService;
  const emailClient: EmailClient = {
    send: vi.fn(async (message) => {
      sendCalls.push({ to: message.to, subject: message.subject });
      return (
        options.outcome ?? { accepted: true, providerMessageId: 'sg-msg-1' }
      );
    }),
  };
  const adapter = new EmailChannelAdapter(
    emailClient,
    config,
    db,
    templates,
    contacts,
  );
  return { adapter, sendCalls, sqlCalls, emailClient };
}

describe('EmailChannelAdapter', () => {
  it('declares the EMAIL channel', () => {
    expect(build({}).adapter.channel).toBe('EMAIL');
  });

  it('sends, records SENT and returns the per-target result', async () => {
    const { adapter, sendCalls, sqlCalls } = build({ email: RECIPIENT });
    const result = await adapter.send(request());

    expect(sendCalls).toEqual([{ to: RECIPIENT, subject: 'Outbid' }]);
    expect(result.errorCode ?? null).toBeNull();
    expect(result.deviceResults).toEqual([
      {
        targetId: DELIVERY_ID,
        correlationKey: sha256Email(RECIPIENT),
        status: 'SENT',
        errorCode: null,
      },
    ]);

    const insert = sqlCalls.find((call) =>
      /INSERT INTO email_deliveries/.test(call.sql),
    );
    expect(insert).toBeDefined();
    // Recipient is stored MASKED, never raw.
    expect(insert!.params[1]).toBe('n*****@example.com');
    expect(insert!.params).not.toContain(RECIPIENT);

    const update = sqlCalls.find((call) =>
      /SET status = 'SENT'/.test(call.sql),
    );
    expect(update).toBeDefined();
    expect(update!.params).toEqual(['sg-msg-1', DELIVERY_ID]);
  });

  it('fails permanently with EMAIL_NOT_CONFIGURED and never touches DB/network', async () => {
    const { adapter, sendCalls, sqlCalls } = build({
      configured: false,
      email: RECIPIENT,
    });
    const result = await adapter.send(request());
    expect(result.deviceResults).toEqual([]);
    expect(result.errorCode).toBe('EMAIL_NOT_CONFIGURED');
    expect(sendCalls).toHaveLength(0);
    expect(sqlCalls).toHaveLength(0);
  });

  it('fails permanently with EMAIL_NO_RECIPIENT when the user or contact is unknown', async () => {
    const noUser = build({ email: RECIPIENT });
    expect(
      (await noUser.adapter.send(request({ userId: null }))).errorCode,
    ).toBe('EMAIL_NO_RECIPIENT');

    const noContact = build({ email: null });
    const result = await noContact.adapter.send(request());
    expect(result.errorCode).toBe('EMAIL_NO_RECIPIENT');
    expect(result.deviceResults).toEqual([]);
    expect(noContact.sendCalls).toHaveLength(0);
  });

  it('maps provider rejection to a FAILED per-target result and marks the delivery FAILED', async () => {
    const { adapter, sqlCalls } = build({
      email: RECIPIENT,
      outcome: { accepted: false, errorCode: 'EMAIL_RATE_LIMITED' },
    });
    const result = await adapter.send(request());
    expect(result.deviceResults).toEqual([
      {
        targetId: DELIVERY_ID,
        correlationKey: sha256Email(RECIPIENT),
        status: 'FAILED',
        errorCode: 'EMAIL_RATE_LIMITED',
      },
    ]);
    const update = sqlCalls.find((call) =>
      /SET status = 'FAILED'/.test(call.sql),
    );
    expect(update!.params).toEqual(['EMAIL_RATE_LIMITED', DELIVERY_ID]);
  });

  it('propagates template errors as permanent aggregate codes without a send', async () => {
    for (const code of [
      'TEMPLATE_NOT_FOUND',
      'TEMPLATE_VARS_MISSING',
      'TEMPLATE_RENDER_FAILED',
    ] as const) {
      const { adapter, sendCalls } = build({
        email: RECIPIENT,
        renderError: new TemplateRenderError(code, [], 'x'),
      });
      const result = await adapter.send(request());
      expect(result.errorCode).toBe(code);
      expect(result.deviceResults).toEqual([]);
      expect(sendCalls).toHaveLength(0);
    }
  });

  it('rethrows unexpected template service failures', async () => {
    const templates = {
      render: vi.fn(async () => {
        throw new Error('db down');
      }),
    } as unknown as EmailTemplateService;
    const { adapter } = build({ email: RECIPIENT });
    (adapter as unknown as { templates: EmailTemplateService }).templates =
      templates;
    await expect(adapter.send(request())).rejects.toThrow('db down');
  });
});
