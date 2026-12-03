import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { UserContactsService } from '../../contacts/user-contacts.service.js';
import type {
  ChannelAdapter,
  ChannelSendRequest,
  ChannelSendResult,
} from '../channel-adapter.interface.js';
import {
  EMAIL_CLIENT,
  emailCredentialsFromEnv,
  type EmailClient,
} from './email-client.js';
import { maskEmail, sha256Email } from './email-masking.js';
import {
  EmailTemplateService,
  type RenderedTemplate,
} from './email-template.service.js';
import { TemplateRenderError } from './template-renderer.js';

/**
 * EMAIL channel adapter (NEB-75): transactional and system messages per SRS.
 *
 * Unlike PUSH, dispatch resolves no targets for EMAIL: the adapter owns
 * recipient resolution (user_contacts), template rendering and the
 * email_deliveries bookkeeping, and reports exactly one per-target result so
 * the shared dispatch/attempt machinery (status, retry classification,
 * delivery_attempt_devices) works unchanged. correlationKey is the sha256 of
 * the recipient address — never the address itself.
 *
 * Delivery tracking: an email_deliveries row is inserted PENDING before the
 * provider call, then moved to SENT (provider acceptance, provider_message_id
 * recorded) or FAILED (normalized error code). DELIVERED/BOUNCED are set only
 * by the signed SendGrid webhook (email-webhook module).
 *
 * This adapter never logs or persists raw addresses or raw provider errors.
 */
@Injectable()
export class EmailChannelAdapter implements ChannelAdapter {
  readonly channel = 'EMAIL' as const;

  constructor(
    @Inject(EMAIL_CLIENT) private readonly emailClient: EmailClient,
    private readonly config: ConfigService,
    // DataSource must be a value import: emitDecoratorMetadata needs the
    // runtime class for NestJS constructor injection.
    private readonly db: DataSource,
    private readonly templates: EmailTemplateService,
    private readonly contacts: UserContactsService,
  ) {}

  async send(request: ChannelSendRequest): Promise<ChannelSendResult> {
    if (!emailCredentialsFromEnv(this.config)) {
      // Operational misconfiguration: permanent, no delivery row (no send).
      return { deviceResults: [], errorCode: 'EMAIL_NOT_CONFIGURED' };
    }
    if (!request.userId) {
      return { deviceResults: [], errorCode: 'EMAIL_NO_RECIPIENT' };
    }
    const recipient = await this.contacts.findEmailByUserId(request.userId);
    if (!recipient) {
      // No contact for this user: permanent (a retry cannot invent one).
      return { deviceResults: [], errorCode: 'EMAIL_NO_RECIPIENT' };
    }

    let rendered: RenderedTemplate;
    try {
      rendered = await this.templates.render(request.notificationType, {
        title: request.title ?? request.notificationType,
        content: request.content,
        type: request.notificationType,
      });
    } catch (error) {
      if (error instanceof TemplateRenderError) {
        return { deviceResults: [], errorCode: error.code };
      }
      throw error;
    }

    const correlationKey = sha256Email(recipient);
    const deliveryId = await this.insertDelivery(request, rendered, recipient);

    const outcome = await this.emailClient.send({
      to: recipient,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    });

    if (outcome.accepted) {
      await this.db.query(
        `UPDATE email_deliveries
         SET status = 'SENT', provider_message_id = $1, sent_at = now(), updated_at = now()
         WHERE id = $2`,
        [outcome.providerMessageId, deliveryId],
      );
      return {
        deviceResults: [
          {
            targetId: deliveryId,
            correlationKey,
            status: 'SENT',
            errorCode: null,
          },
        ],
        errorCode: null,
      };
    }

    await this.db.query(
      `UPDATE email_deliveries
       SET status = 'FAILED', error_code = $1, updated_at = now()
       WHERE id = $2`,
      [outcome.errorCode, deliveryId],
    );
    return {
      deviceResults: [
        {
          targetId: deliveryId,
          correlationKey,
          status: 'FAILED',
          errorCode: outcome.errorCode,
        },
      ],
    };
  }

  /** PENDING row before any network I/O so aborted sends stay auditable. */
  private async insertDelivery(
    request: ChannelSendRequest,
    rendered: RenderedTemplate,
    recipient: string,
  ): Promise<string> {
    const rows = (await this.db.query(
      `INSERT INTO email_deliveries
         (notification_id, recipient_email_masked, template_key, template_version, locale, status)
       VALUES ($1, $2, $3, $4, $5, 'PENDING')
       RETURNING id`,
      [
        request.notificationId,
        maskEmail(recipient),
        rendered.templateKey,
        rendered.version,
        rendered.locale,
      ],
    )) as Array<{ id: string }>;
    return rows[0].id;
  }
}
