import { EntityManager } from 'typeorm';
import {
  AuditLogEntity,
  OutboxEventEntity,
} from '../database/entities/identity.entities.js';

export async function writeAudit(
  manager: EntityManager,
  actorUserId: string | null,
  action: string,
  entityType: string,
  entityId: string | null,
  details: unknown = {},
  ipAddress?: string | null,
): Promise<void> {
  await manager.getRepository(AuditLogEntity).insert({
    actorUserId,
    action,
    entityType,
    entityId,
    details: (details ?? {}) as Record<string, unknown>,
    ipAddress: ipAddress || null,
  });
}

export async function writeOutbox(
  manager: EntityManager,
  eventId: string,
  aggregateType: string,
  aggregateId: string,
  payload: unknown,
): Promise<void> {
  await manager.getRepository(OutboxEventEntity).insert({
    eventId,
    aggregateType,
    aggregateId,
    payload: (payload ?? {}) as Record<string, unknown>,
  });
}

export function isUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { code?: string; driverError?: { code?: string } };
  return candidate.code === '23505' || candidate.driverError?.code === '23505';
}
