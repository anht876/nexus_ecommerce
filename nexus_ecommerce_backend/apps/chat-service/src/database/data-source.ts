import { DataSource } from 'typeorm';
import { CHAT_ENTITIES } from './entities/index.js';
import { InitChatSchema1795069800000 } from './migrations/1795069800000-InitChatSchema.js';
import { AddChatMediaAndProducts1795069800001 } from './migrations/1795069800001-AddChatMediaAndProducts.js';
import { AddChatVoiceCalls1795069800002 } from './migrations/1795069800002-AddChatVoiceCalls.js';
import { resolveChatDatabaseUrl } from './database-url.js';

export const CHAT_MIGRATIONS = [
  InitChatSchema1795069800000,
  AddChatMediaAndProducts1795069800001,
  AddChatVoiceCalls1795069800002,
];

export function createChatDataSource(
  url = resolveChatDatabaseUrl(),
): DataSource {
  return new DataSource({
    type: 'postgres',
    url,
    entities: CHAT_ENTITIES,
    migrations: CHAT_MIGRATIONS,
    synchronize: false,
    migrationsRun: false,
  });
}
