import { ChatBlockEntity } from './chat-block.entity.js';
import { ChatCallEntity } from './chat-call.entity.js';
import { ChatConversationEntity } from './chat-conversation.entity.js';
import { ChatMessageEntity } from './chat-message.entity.js';

export { ChatBlockEntity } from './chat-block.entity.js';
export { ChatCallEntity } from './chat-call.entity.js';
export { ChatConversationEntity } from './chat-conversation.entity.js';
export { ChatMessageEntity } from './chat-message.entity.js';

export const CHAT_ENTITIES = [
  ChatConversationEntity,
  ChatMessageEntity,
  ChatBlockEntity,
  ChatCallEntity,
];
