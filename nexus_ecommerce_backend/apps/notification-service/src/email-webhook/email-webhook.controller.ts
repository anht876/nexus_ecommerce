import {
  BadRequestException,
  Controller,
  Headers,
  HttpCode,
  Logger,
  Post,
  Req,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiExcludeEndpoint,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { ConfigService } from '@nestjs/config';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { EmailWebhookService } from './email-webhook.service.js';
import {
  loadSendgridPublicKey,
  SENDGRID_WEBHOOK_PUBLIC_KEY_ENV,
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
  verifySendgridSignature,
} from './sendgrid-signature.js';

/**
 * SendGrid Event Webhook endpoint (NEB-75): POST /webhooks/sendgrid.
 *
 * Auth is the provider's ECDSA signature over `timestamp + RAW body bytes`
 * (headers X-Twilio-Email-Event-Webhook-Signature / -Timestamp, public key
 * from SENDGRID_WEBHOOK_PUBLIC_KEY) — NOT the JWT guard: SendGrid cannot
 * carry a user token. Wrong/missing signature or timestamp is rejected with
 * 401 before any parsing; a malformed body is 400; missing key configuration
 * is 503 (the endpoint cannot be trusted without it).
 *
 * Idempotent: events are deduplicated by sg_event_id, replays answer 200
 * without re-applying state. Responses are always 2xx for accepted batches
 * so SendGrid does not retry forever on individual unknown events.
 *
 * Hidden from public Swagger (@ApiExcludeEndpoint) per ticket decision; the
 * annotations below stay complete so the team can expose it by removing the
 * decorator. NOTE: exposing this endpoint to the internet (directly or via
 * api-gateway) is a separate deployment dependency and is NOT part of
 * NEB-75; the gateway is not modified here.
 */
@ApiTags('Email Webhook')
@Controller('webhooks')
export class EmailWebhookController {
  private readonly logger = new Logger(EmailWebhookController.name);

  constructor(
    private readonly webhook: EmailWebhookService,
    private readonly config: ConfigService,
  ) {}

  @Post('sendgrid')
  @HttpCode(200)
  @ApiExcludeEndpoint()
  @ApiOperation({
    summary: 'SendGrid event webhook (signature-authenticated)',
    description:
      'Receives SendGrid email events (delivered, bounce, dropped, ...) and advances the delivery state machine SENT -> DELIVERED / BOUNCED. Authentication: ECDSA P-256 signature over timestamp + raw body, headers ' +
      SIGNATURE_HEADER +
      ' and ' +
      TIMESTAMP_HEADER +
      ', verified against SENDGRID_WEBHOOK_PUBLIC_KEY (base64 DER SPKI). Idempotent by sg_event_id: duplicate deliveries return 200 and change nothing. Only whitelisted fields are stored, with the recipient email masked.',
  })
  @ApiResponse({
    status: 200,
    description:
      'data: { received, stored, duplicated, unmatched, transitioned }. Duplicated counts replays; unmatched counts events whose sg_message_id matches no stored delivery.',
  })
  @ApiResponse({
    status: 400,
    description:
      'Body is not a JSON array of events (code EMAIL_WEBHOOK_BAD_PAYLOAD), or raw bytes are unavailable for signature verification.',
  })
  @ApiResponse({
    status: 401,
    description:
      'Missing or invalid signature/timestamp headers (code EMAIL_WEBHOOK_SIGNATURE_INVALID). The body is NOT processed.',
  })
  @ApiResponse({
    status: 503,
    description:
      'SENDGRID_WEBHOOK_PUBLIC_KEY is not configured or malformed (code EMAIL_WEBHOOK_NOT_CONFIGURED): the endpoint refuses all events rather than accept them unverified.',
  })
  async handleSendgridEvents(
    @Req() request: RawBodyRequest<Request>,
    @Headers(SIGNATURE_HEADER) signature: string | undefined,
    @Headers(TIMESTAMP_HEADER) timestamp: string | undefined,
  ): Promise<{
    received: number;
    stored: number;
    duplicated: number;
    unmatched: number;
    transitioned: number;
  }> {
    const publicKeyEnv = this.config.get<string>(
      SENDGRID_WEBHOOK_PUBLIC_KEY_ENV,
    );
    if (!publicKeyEnv) {
      throw new ServiceUnavailableException({
        code: 'EMAIL_WEBHOOK_NOT_CONFIGURED',
        message: 'Email webhook verification key is not configured.',
      });
    }

    const rawBody = request.rawBody;
    if (!signature || !timestamp || !rawBody || rawBody.length === 0) {
      throw new BadRequestException({
        code: 'EMAIL_WEBHOOK_BAD_PAYLOAD',
        message: 'Signature headers and a non-empty raw body are required.',
      });
    }

    let publicKey;
    try {
      publicKey = loadSendgridPublicKey(publicKeyEnv);
    } catch {
      throw new ServiceUnavailableException({
        code: 'EMAIL_WEBHOOK_NOT_CONFIGURED',
        message: 'Email webhook verification key is malformed.',
      });
    }

    const valid = verifySendgridSignature({
      publicKey,
      timestamp,
      signatureBase64: signature,
      rawBody,
    });
    if (!valid) {
      // No detail about the failure is returned or logged (oracle avoidance).
      this.logger.warn('Rejected webhook call with an invalid signature.');
      throw new UnauthorizedException({
        code: 'EMAIL_WEBHOOK_SIGNATURE_INVALID',
        message: 'Webhook signature verification failed.',
      });
    }

    let body: unknown;
    try {
      body = JSON.parse(rawBody.toString('utf8'));
    } catch {
      throw new BadRequestException({
        code: 'EMAIL_WEBHOOK_BAD_PAYLOAD',
        message: 'Webhook body is not valid JSON.',
      });
    }
    if (!Array.isArray(body)) {
      throw new BadRequestException({
        code: 'EMAIL_WEBHOOK_BAD_PAYLOAD',
        message: 'Webhook body must be a JSON array of events.',
      });
    }

    return this.webhook.processEvents(body);
  }
}
