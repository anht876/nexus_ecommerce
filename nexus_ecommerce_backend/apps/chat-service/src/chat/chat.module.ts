import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ChatRealtimePublisher } from '../common/chat-realtime.publisher.js';
import { ChatBlockEntity } from '../database/entities/chat-block.entity.js';
import { ChatConversationEntity } from '../database/entities/chat-conversation.entity.js';
import { ChatMessageEntity } from '../database/entities/chat-message.entity.js';
import { CatalogProductClient } from '../identity/catalog-product.client.js';
import { IdentityProfileClient } from '../identity/identity-profile.client.js';
import { ChatAttachmentStorage } from './chat-attachment.storage.js';
import { ChatCallService } from './chat-call.service.js';
import { ChatController } from './chat.controller.js';
import { ChatService } from './chat.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ChatConversationEntity,
      ChatMessageEntity,
      ChatBlockEntity,
    ]),
  ],
  controllers: [ChatController],
  providers: [
    ChatService,
    ChatAttachmentStorage,
    ChatCallService,
    IdentityProfileClient,
    CatalogProductClient,
    ChatRealtimePublisher,
  ],
  exports: [ChatService],
})
export class ChatModule {}
