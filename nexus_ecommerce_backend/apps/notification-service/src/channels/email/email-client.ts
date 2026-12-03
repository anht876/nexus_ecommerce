import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * Thin SendGrid Web API wrapper (NEB-75), mirroring the FcmClient boundary:
 * everything above this layer programs against the EmailClient interface, so
 * unit and integration tests fake email at this boundary and never touch the
 * network. Plain HTTPS via global fetch — no SDK dependency.
 *
 * Credentials come from environment only (SENDGRID_API_KEY, EMAIL_FROM_
 * ADDRESS). Resolution is LAZY (per send): missing credentials must never
 * crash bootstrap; callers check emailCredentialsFromEnv first and record a
 * permanent EMAIL_NOT_CONFIGURED failure instead.
 */

export const EMAIL_CLIENT = 'EMAIL_CLIENT';

export const EMAIL_ENV = {
  apiKey: 'SENDGRID_API_KEY',
  fromAddress: 'EMAIL_FROM_ADDRESS',
} as const;

export interface EmailCredentials {
  apiKey: string;
  fromAddress: string;
}

export interface EmailMessage {
  /** Recipient address (PII): must never be logged by any layer. */
  to: string;
  subject: string;
  html: string;
  /** Plain-text fallback derived from the rendered template. */
  text: string;
}

export type EmailSendOutcome =
  | { accepted: true; providerMessageId: string | null }
  | { accepted: false; errorCode: string };

export interface EmailClient {
  send(message: EmailMessage): Promise<EmailSendOutcome>;
}

/** Returns the credentials when BOTH env vars are present, else null. */
export function emailCredentialsFromEnv(
  config: ConfigService,
): EmailCredentials | null {
  const apiKey = config.get<string>(EMAIL_ENV.apiKey);
  const fromAddress = config.get<string>(EMAIL_ENV.fromAddress);
  if (!apiKey || !fromAddress) return null;
  return { apiKey, fromAddress };
}

export const SENDGRID_SEND_PATH = '/v3/mail/send';
export const SENDGRID_BASE_URL = 'https://api.sendgrid.com';

/**
 * Maps a SendGrid HTTP response to the shared delivery error vocabulary
 * (see email-error-codes.ts). Pure function, exported for unit tests:
 * 202 = accepted; 401/403 = credentials; 400 = payload/recipient;
 * 429/5xx = transient provider problems.
 */
export function mapSendgridResponse(
  status: number,
  xMessageId: string | null,
): EmailSendOutcome {
  if (status === 202 || status === 200) {
    return { accepted: true, providerMessageId: xMessageId };
  }
  return { accepted: false, errorCode: errorCodeForStatus(status) };
}

function errorCodeForStatus(status: number): string {
  if (status === 401 || status === 403) return 'EMAIL_PROVIDER_AUTH';
  if (status === 400) return 'EMAIL_INVALID_RECIPIENT';
  if (status === 429) return 'EMAIL_RATE_LIMITED';
  if (status >= 500) return 'EMAIL_PROVIDER_UNAVAILABLE';
  return 'EMAIL_PROVIDER_ERROR';
}

@Injectable()
export class SendgridEmailClient implements EmailClient {
  private readonly logger = new Logger(SendgridEmailClient.name);

  constructor(private readonly config: ConfigService) {}

  async send(message: EmailMessage): Promise<EmailSendOutcome> {
    const credentials = emailCredentialsFromEnv(this.config);
    if (!credentials) {
      return { accepted: false, errorCode: 'EMAIL_NOT_CONFIGURED' };
    }
    const baseUrl =
      this.config.get<string>('SENDGRID_BASE_URL') ?? SENDGRID_BASE_URL;
    try {
      const response = await fetch(`${baseUrl}${SENDGRID_SEND_PATH}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${credentials.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(
          buildSendgridPayload(credentials.fromAddress, message),
        ),
      });
      return mapSendgridResponse(
        response.status,
        response.headers.get('x-message-id'),
      );
    } catch {
      // Network/timeout: transient. The raw error (which may embed the URL
      // or headers) is never logged or persisted.
      this.logger.warn('SendGrid send failed at transport level (transient).');
      return { accepted: false, errorCode: 'EMAIL_PROVIDER_UNAVAILABLE' };
    }
  }
}

/** Pure payload builder, exported for unit tests. */
export function buildSendgridPayload(
  fromAddress: string,
  message: EmailMessage,
): Record<string, unknown> {
  return {
    personalizations: [{ to: [{ email: message.to }] }],
    from: { email: fromAddress },
    subject: message.subject,
    content: [
      { type: 'text/plain', value: message.text },
      { type: 'text/html', value: message.html },
    ],
  };
}
