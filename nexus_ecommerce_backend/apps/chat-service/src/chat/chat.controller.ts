import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Request,
  Res,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import { FilesInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import type { ChatAuthenticatedRequest } from '../auth/jwt-auth.guard.js';
import { ChatService } from './chat.service.js';
import { ChatCallService } from './chat-call.service.js';
import { ChatCallSignalDto } from './dto/chat-call.dto.js';
import { ChatAttachmentStorage } from './chat-attachment.storage.js';
import type { UploadedChatFile } from './chat-attachment.storage.js';
import {
  CreateConversationDto,
  EditMessageDto,
  ListConversationsDto,
  ListMessagesDto,
  SendMessageDto,
  ShareProductMessageDto,
  UploadMessageDto,
} from './dto/chat.dto.js';

@ApiTags('Chat')
@ApiBearerAuth()
@Controller('conversations')
@UseGuards(JwtAuthGuard)
export class ChatController {
  constructor(
    private readonly chat: ChatService,
    private readonly attachmentStorage: ChatAttachmentStorage,
    private readonly calls: ChatCallService,
  ) {}

  @Get('unread-count')
  @ApiOperation({ summary: 'Get the current user unread message count' })
  unreadCount(@Request() request: ChatAuthenticatedRequest) {
    return this.chat.unreadCount(request.user);
  }

  @Get()
  @ApiOperation({ summary: 'List the current user buyer-seller conversations' })
  list(
    @Request() request: ChatAuthenticatedRequest,
    @Query() query: ListConversationsDto,
  ) {
    return this.chat.listConversations(request.user, query);
  }

  @Post()
  @ApiOperation({
    summary: 'Create or return an existing buyer-seller conversation',
  })
  create(
    @Request() request: ChatAuthenticatedRequest,
    @Body() dto: CreateConversationDto,
  ) {
    return this.chat.createConversation(request.user, dto);
  }

  @Get(':conversationId')
  @ApiOperation({
    summary: 'Get a conversation the current user participates in',
  })
  getConversation(
    @Request() request: ChatAuthenticatedRequest,
    @Param('conversationId', new ParseUUIDPipe({ version: '4' }))
    conversationId: string,
  ) {
    return this.chat.getConversation(request.user, conversationId);
  }

  @Get(':conversationId/presence')
  @ApiOperation({
    summary: 'Get the other participant online / last active status',
  })
  participantPresence(
    @Request() request: ChatAuthenticatedRequest,
    @Param('conversationId', new ParseUUIDPipe({ version: '4' }))
    conversationId: string,
  ) {
    return this.chat.getParticipantPresence(request.user, conversationId);
  }

  @Get(':conversationId/messages')
  @ApiOperation({ summary: 'Get a paginated conversation message history' })
  listMessages(
    @Request() request: ChatAuthenticatedRequest,
    @Param('conversationId', new ParseUUIDPipe({ version: '4' }))
    conversationId: string,
    @Query() query: ListMessagesDto,
  ) {
    return this.chat.listMessages(request.user, conversationId, query);
  }

  @Post(':conversationId/messages')
  @ApiOperation({ summary: 'Send a text message to a conversation' })
  sendMessage(
    @Request() request: ChatAuthenticatedRequest,
    @Param('conversationId', new ParseUUIDPipe({ version: '4' }))
    conversationId: string,
    @Body() dto: SendMessageDto,
  ) {
    return this.chat.sendMessage(request.user, conversationId, dto);
  }

  @Post(':conversationId/messages/attachments')
  @UseInterceptors(
    FilesInterceptor('files', 5, {
      limits: { fileSize: 10 * 1024 * 1024, files: 5 },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['files'],
      properties: {
        files: { type: 'array', items: { type: 'string', format: 'binary' } },
        caption: { type: 'string', maxLength: 1000 },
        clientMessageId: { type: 'string', maxLength: 100 },
      },
    },
  })
  @ApiOperation({
    summary:
      'Send up to five image or document attachments in one chat message',
  })
  uploadAttachments(
    @Request() request: ChatAuthenticatedRequest,
    @Param('conversationId', new ParseUUIDPipe({ version: '4' }))
    conversationId: string,
    @Body() dto: UploadMessageDto,
    @UploadedFiles() files: UploadedChatFile[] | undefined,
  ) {
    return this.persistUploadedAttachments(request, conversationId, dto, files);
  }

  @Get(':conversationId/messages/:messageId/attachments/:attachmentId')
  @ApiProduces('application/octet-stream')
  @ApiOperation({
    summary:
      'Download a private chat attachment (conversation participants only)',
  })
  async downloadAttachment(
    @Request() request: ChatAuthenticatedRequest,
    @Param('conversationId', new ParseUUIDPipe({ version: '4' }))
    conversationId: string,
    @Param('messageId', new ParseUUIDPipe({ version: '4' })) messageId: string,
    @Param('attachmentId', new ParseUUIDPipe({ version: '4' }))
    attachmentId: string,
    @Res() response: Response,
  ): Promise<void> {
    const attachment = await this.chat.getAttachment(
      request.user,
      conversationId,
      messageId,
      attachmentId,
    );
    const content = await this.attachmentStorage.read(attachment.storageKey);
    const safeFallback = attachment.originalName.replace(
      /[^A-Za-z0-9._-]/g,
      '_',
    );
    const encodedName = encodeURIComponent(attachment.originalName).replace(
      /['()*]/g,
      (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
    );
    response.setHeader('Content-Type', attachment.mimeType);
    response.setHeader(
      'Content-Disposition',
      `${attachment.isImage ? 'inline' : 'attachment'}; filename="${safeFallback}"; filename*=UTF-8''${encodedName}`,
    );
    response.setHeader('Content-Length', content.length);
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; sandbox",
    );
    response.send(content);
  }

  @Post(':conversationId/products')
  @ApiOperation({
    summary:
      'Share an active Catalog product as a preview card in the conversation',
  })
  shareProduct(
    @Request() request: ChatAuthenticatedRequest,
    @Param('conversationId', new ParseUUIDPipe({ version: '4' }))
    conversationId: string,
    @Body() dto: ShareProductMessageDto,
  ) {
    return this.chat.shareProductMessage(
      request.user,
      conversationId,
      dto.productId,
      dto.content,
      dto.clientMessageId,
    );
  }

  @Get(':conversationId/calls/ice-servers')
  @ApiOperation({
    summary: 'Get WebRTC ICE/STUN/TURN configuration for this conversation',
  })
  iceServers(
    @Request() request: ChatAuthenticatedRequest,
    @Param('conversationId', new ParseUUIDPipe({ version: '4' }))
    conversationId: string,
  ) {
    return this.calls.getIceServers(request.user, conversationId);
  }

  @Post(':conversationId/calls')
  @ApiOperation({
    summary:
      'Start an audio call after both participants sent at least 11 messages',
  })
  createCall(
    @Request() request: ChatAuthenticatedRequest,
    @Param('conversationId', new ParseUUIDPipe({ version: '4' }))
    conversationId: string,
  ) {
    return this.calls.createCall(request.user, conversationId);
  }

  @Get(':conversationId/calls/:callId')
  @ApiOperation({ summary: 'Get a voice call state' })
  getCall(
    @Request() request: ChatAuthenticatedRequest,
    @Param('conversationId', new ParseUUIDPipe({ version: '4' }))
    conversationId: string,
    @Param('callId', new ParseUUIDPipe({ version: '4' })) callId: string,
  ) {
    return this.calls.getCall(request.user, conversationId, callId);
  }

  @Post(':conversationId/calls/:callId/accept')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Accept an incoming voice call' })
  acceptCall(
    @Request() request: ChatAuthenticatedRequest,
    @Param('conversationId', new ParseUUIDPipe({ version: '4' }))
    conversationId: string,
    @Param('callId', new ParseUUIDPipe({ version: '4' })) callId: string,
  ) {
    return this.calls.acceptCall(request.user, conversationId, callId);
  }

  @Post(':conversationId/calls/:callId/decline')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Decline an incoming voice call' })
  declineCall(
    @Request() request: ChatAuthenticatedRequest,
    @Param('conversationId', new ParseUUIDPipe({ version: '4' }))
    conversationId: string,
    @Param('callId', new ParseUUIDPipe({ version: '4' })) callId: string,
  ) {
    return this.calls.declineCall(request.user, conversationId, callId);
  }

  @Post(':conversationId/calls/:callId/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Cancel a ringing voice call initiated by the current user',
  })
  cancelCall(
    @Request() request: ChatAuthenticatedRequest,
    @Param('conversationId', new ParseUUIDPipe({ version: '4' }))
    conversationId: string,
    @Param('callId', new ParseUUIDPipe({ version: '4' })) callId: string,
  ) {
    return this.calls.cancelCall(request.user, conversationId, callId);
  }

  @Post(':conversationId/calls/:callId/end')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'End an accepted voice call' })
  endCall(
    @Request() request: ChatAuthenticatedRequest,
    @Param('conversationId', new ParseUUIDPipe({ version: '4' }))
    conversationId: string,
    @Param('callId', new ParseUUIDPipe({ version: '4' })) callId: string,
  ) {
    return this.calls.endCall(request.user, conversationId, callId);
  }

  @Post(':conversationId/calls/:callId/signal')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Relay a WebRTC offer, answer or ICE candidate to the other call participant',
  })
  sendCallSignal(
    @Request() request: ChatAuthenticatedRequest,
    @Param('conversationId', new ParseUUIDPipe({ version: '4' }))
    conversationId: string,
    @Param('callId', new ParseUUIDPipe({ version: '4' })) callId: string,
    @Body() dto: ChatCallSignalDto,
  ) {
    return this.calls.sendSignal(request.user, conversationId, callId, dto);
  }

  @Post(':conversationId/read')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Mark incoming messages in a conversation as read' })
  markRead(
    @Request() request: ChatAuthenticatedRequest,
    @Param('conversationId', new ParseUUIDPipe({ version: '4' }))
    conversationId: string,
  ) {
    return this.chat.markRead(request.user, conversationId);
  }

  @Post(':conversationId/archive')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Archive a conversation for the current user only' })
  archive(
    @Request() request: ChatAuthenticatedRequest,
    @Param('conversationId', new ParseUUIDPipe({ version: '4' }))
    conversationId: string,
  ) {
    return this.chat.archive(request.user, conversationId, true);
  }

  @Delete(':conversationId/archive')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Unarchive a conversation for the current user' })
  unarchive(
    @Request() request: ChatAuthenticatedRequest,
    @Param('conversationId', new ParseUUIDPipe({ version: '4' }))
    conversationId: string,
  ) {
    return this.chat.archive(request.user, conversationId, false);
  }

  @Post(':conversationId/close')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Close a conversation for both participants' })
  close(
    @Request() request: ChatAuthenticatedRequest,
    @Param('conversationId', new ParseUUIDPipe({ version: '4' }))
    conversationId: string,
  ) {
    return this.chat.close(request.user, conversationId, 'CLOSED');
  }

  @Post(':conversationId/reopen')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reopen a conversation for both participants' })
  reopen(
    @Request() request: ChatAuthenticatedRequest,
    @Param('conversationId', new ParseUUIDPipe({ version: '4' }))
    conversationId: string,
  ) {
    return this.chat.close(request.user, conversationId, 'OPEN');
  }

  @Post(':conversationId/block')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Block a conversation for both participants' })
  block(
    @Request() request: ChatAuthenticatedRequest,
    @Param('conversationId', new ParseUUIDPipe({ version: '4' }))
    conversationId: string,
  ) {
    return this.chat.block(request.user, conversationId, true);
  }

  @Delete(':conversationId/block')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Remove the current user conversation block' })
  unblock(
    @Request() request: ChatAuthenticatedRequest,
    @Param('conversationId', new ParseUUIDPipe({ version: '4' }))
    conversationId: string,
  ) {
    return this.chat.block(request.user, conversationId, false);
  }

  @Patch(':conversationId/messages/:messageId')
  @ApiOperation({
    summary: 'Edit one of the current user messages within 15 minutes',
  })
  editMessage(
    @Request() request: ChatAuthenticatedRequest,
    @Param('conversationId', new ParseUUIDPipe({ version: '4' }))
    conversationId: string,
    @Param('messageId', new ParseUUIDPipe({ version: '4' })) messageId: string,
    @Body() dto: EditMessageDto,
  ) {
    return this.chat.editMessage(request.user, conversationId, messageId, dto);
  }

  @Delete(':conversationId/messages/:messageId')
  @ApiOperation({ summary: 'Recall one of the current user messages' })
  deleteMessage(
    @Request() request: ChatAuthenticatedRequest,
    @Param('conversationId', new ParseUUIDPipe({ version: '4' }))
    conversationId: string,
    @Param('messageId', new ParseUUIDPipe({ version: '4' })) messageId: string,
  ) {
    return this.chat.deleteMessage(request.user, conversationId, messageId);
  }

  private async persistUploadedAttachments(
    request: ChatAuthenticatedRequest,
    conversationId: string,
    dto: UploadMessageDto,
    files: UploadedChatFile[] | undefined,
  ) {
    if (!files?.length) {
      throw new BadRequestException({
        code: 'CHAT_ATTACHMENT_REQUIRED',
        message: 'Attach at least one file using the "files" field.',
      });
    }
    // Reject non-participants/closed/blocked conversations before writing files to disk.
    await this.chat.assertCanSendMessage(request.user, conversationId);
    const stored = await this.attachmentStorage.store(files);
    try {
      const result = await this.chat.sendAttachmentMessage(
        request.user,
        conversationId,
        dto.caption,
        dto.clientMessageId,
        stored,
      );
      if (!result.created) await this.attachmentStorage.remove(stored);
      return result;
    } catch (error) {
      await this.attachmentStorage.remove(stored);
      throw error;
    }
  }
}
