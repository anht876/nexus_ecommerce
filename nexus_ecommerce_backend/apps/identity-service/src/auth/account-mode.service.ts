import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  AuthSessionEntity,
  RoleEntity,
  UserEntity,
  UserRoleEntity,
} from '../database/entities/identity.entities.js';
import { writeAudit, writeOutbox } from '../common/audit.util.js';
import { IdentityRealtimePublisher } from '../common/identity-realtime.publisher.js';

type AccountMode = 'BUYER' | 'SELLER';

@Injectable()
export class AccountModeService {
  constructor(
    private readonly db: DataSource,
    private readonly realtime: IdentityRealtimePublisher,
  ) {}

  availableModes(roles: string[]): AccountMode[] {
    return (['BUYER', 'SELLER'] as const).filter((mode) =>
      roles.includes(mode),
    );
  }

  getCurrent(
    userId: string,
    sessionId: string,
    roles: string[],
    activeMode: AccountMode | null,
  ) {
    const availableModes = this.availableModes(roles);
    const resolvedMode =
      activeMode && availableModes.includes(activeMode)
        ? activeMode
        : availableModes.includes('BUYER')
          ? 'BUYER'
          : (availableModes[0] ?? null);
    return {
      userId,
      sessionId,
      activeMode: resolvedMode,
      availableModes,
      canSwitchMode:
        availableModes.includes('BUYER') && availableModes.includes('SELLER'),
    };
  }

  async setMode(
    userId: string,
    sessionId: string,
    requestedMode: AccountMode,
    ip?: string,
  ) {
    const result = await this.db.transaction(async (manager) => {
      const session = await manager
        .getRepository(AuthSessionEntity)
        .createQueryBuilder('s')
        .select(['s.id', 's.activeMode', 's.userId'])
        .innerJoin(UserEntity, 'u', 'u.id = s.userId')
        .addSelect('u.status', 'user_status')
        .addSelect('u.deletedAt', 'user_deleted_at')
        .where('s.id = :sessionId AND s.userId = :userId', {
          sessionId,
          userId,
        })
        .andWhere('s.revokedAt IS NULL')
        .andWhere('s.expiresAt > NOW()')
        .setLock('pessimistic_write', undefined, ['s'])
        .getRawOne<{
          s_id: string;
          s_active_mode: string | null;
          user_status: string;
          user_deleted_at: Date | null;
        }>();
      if (
        !session ||
        session.user_status !== 'ACTIVE' ||
        session.user_deleted_at
      ) {
        throw new NotFoundException({
          code: 'SESSION_NOT_FOUND',
          message: 'The active session was not found.',
        });
      }
      const rolesRows = await manager
        .getRepository(RoleEntity)
        .createQueryBuilder('r')
        .innerJoin(UserRoleEntity, 'ur', 'ur.roleId = r.id')
        .select('r.code', 'code')
        .where('ur.userId = :userId', { userId })
        .andWhere('r.isDeleted = FALSE')
        .orderBy('r.code', 'ASC')
        .getRawMany<{ code: string }>();
      const roles = rolesRows.map((row) => row.code);
      if (!roles.includes(requestedMode)) {
        throw new ForbiddenException({
          code: 'ACCOUNT_MODE_NOT_AVAILABLE',
          message: `The ${requestedMode} mode is not available for this account.`,
        });
      }
      const availableModes = this.availableModes(roles);
      await manager
        .getRepository(AuthSessionEntity)
        .createQueryBuilder()
        .update(AuthSessionEntity)
        .set({ activeMode: requestedMode, lastUsedAt: () => 'NOW()' })
        .where('id = :sessionId', { sessionId })
        .execute();
      if (session.s_active_mode !== requestedMode) {
        await writeAudit(
          manager,
          userId,
          'UserActiveModeChanged',
          'AUTH_SESSION',
          sessionId,
          {
            previousMode: session.s_active_mode ?? null,
            activeMode: requestedMode,
          },
          ip,
        );
        await writeOutbox(manager, 'UserActiveModeChanged', 'USER', userId, {
          userId,
          sessionId,
          activeMode: requestedMode,
        });
      }
      return {
        userId,
        sessionId,
        activeMode: requestedMode,
        availableModes,
        canSwitchMode:
          availableModes.includes('BUYER') && availableModes.includes('SELLER'),
        changed: session.s_active_mode !== requestedMode,
      };
    });
    if (result.changed) {
      await this.realtime.publishToUser(
        'identity.account-mode.changed',
        userId,
        {
          sessionId,
          activeMode: requestedMode,
        },
      );
    }
    const { changed: _changed, ...response } = result;
    return response;
  }
}
