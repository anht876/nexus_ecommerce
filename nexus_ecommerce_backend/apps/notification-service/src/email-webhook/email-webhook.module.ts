import { Module } from '@nestjs/common';
import { EmailWebhookController } from './email-webhook.controller.js';
import { EmailWebhookService } from './email-webhook.service.js';

/**
 * Email webhook module (NEB-75): signature-authenticated SendGrid event
 * endpoint and the delivery state-machine service behind it.
 */
@Module({
  controllers: [EmailWebhookController],
  providers: [EmailWebhookService],
  exports: [EmailWebhookService],
})
export class EmailWebhookModule {}
