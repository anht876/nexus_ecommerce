import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import { isUniqueViolation, writeAudit } from '../common/audit.util.js';
import { IdentityRealtimePublisher } from '../common/identity-realtime.publisher.js';
import {
  PrivilegeEntity,
  RoleEntity,
  RolePrivilegeEntity,
  SystemConfigEntity,
  UserRoleEntity,
} from '../database/entities/identity.entities.js';
import { CreateRoleDto, UpdateRoleDto } from './dto/role.dto.js';

const READ_ONLY_PRIVILEGES = [
  'AUTH.LOGIN',
  'AUTH.LOGOUT',
  'PROFILE.VIEW',
  'PROFILE.UPDATE',
  'PROFILE.CHANGE_PASSWORD',
  'PROFILE.RESET_PASSWORD',
  'PRODUCT.VIEW',
  'PRODUCT.LIST',
  'PRODUCT.SEARCH',
  'CATEGORY.VIEW',
  'CATEGORY.LIST',
  'ORDER.VIEW',
  'ORDER.LIST',
  'AUCTION.VIEW',
  'AUCTION.LIST',
  'AUCTION.VIEW_BID_HISTORY',
  'SHIPPING.QUOTE',
  'SHIPPING.VIEW_SHIPMENT',
  'REPUTATION.VIEW',
  'NOTIFICATION.VIEW',
];

@Injectable()
export class RolesService {
  constructor(
    private readonly db: DataSource,
    private readonly realtime: IdentityRealtimePublisher,
  ) {}

  async list(search?: string, sortBy?: string, sortOrder?: 'ASC' | 'DESC') {
    const direction = sortOrder === 'DESC' ? 'DESC' : 'ASC';
    const sortMap: Record<string, string> = {
      name: 'r.name',
      code: 'r.code',
      createdAt: 'r.createdAt',
    };
    const sortColumn = sortMap[sortBy || 'name'] || 'r.name';
    const query = this.db
      .getRepository(RoleEntity)
      .createQueryBuilder('r')
      .leftJoin(RolePrivilegeEntity, 'rp', 'rp.roleId = r.id')
      .leftJoin(PrivilegeEntity, 'p', 'p.id = rp.privilegeId')
      .select('r.id', 'id')
      .addSelect('r.name', 'name')
      .addSelect('r.code', 'code')
      .addSelect('r.description', 'description')
      .addSelect('r.isSystem', 'is_system')
      .addSelect('r.createdAt', 'created_at')
      .addSelect('r.updatedAt', 'updated_at')
      .addSelect(
        "COALESCE(array_agg(p.code ORDER BY p.code) FILTER (WHERE p.code IS NOT NULL), '{}')",
        'privileges',
      )
      .where('r.isDeleted = FALSE')
      .groupBy('r.id')
      .addGroupBy('r.name')
      .addGroupBy('r.code')
      .addGroupBy('r.description')
      .addGroupBy('r.isSystem')
      .addGroupBy('r.createdAt')
      .addGroupBy('r.updatedAt');
    if (search?.trim()) {
      query.andWhere(
        '(r.name ILIKE :search OR r.code ILIKE :search OR r.description ILIKE :search)',
        { search: `%${search.trim()}%` },
      );
    }
    const rows = await query.orderBy(sortColumn, direction).getRawMany();
    return { items: rows, empty: rows.length === 0 };
  }

  async getById(id: string) {
    const row = await this.db
      .getRepository(RoleEntity)
      .createQueryBuilder('r')
      .leftJoin(RolePrivilegeEntity, 'rp', 'rp.roleId = r.id')
      .leftJoin(PrivilegeEntity, 'p', 'p.id = rp.privilegeId')
      .select('r.id', 'id')
      .addSelect('r.name', 'name')
      .addSelect('r.code', 'code')
      .addSelect('r.description', 'description')
      .addSelect('r.isSystem', 'is_system')
      .addSelect('r.createdAt', 'created_at')
      .addSelect('r.updatedAt', 'updated_at')
      .addSelect(
        "COALESCE(array_agg(p.code ORDER BY p.code) FILTER (WHERE p.code IS NOT NULL), '{}')",
        'privileges',
      )
      .where('r.id = :id', { id })
      .andWhere('r.isDeleted = FALSE')
      .groupBy('r.id')
      .addGroupBy('r.name')
      .addGroupBy('r.code')
      .addGroupBy('r.description')
      .addGroupBy('r.isSystem')
      .addGroupBy('r.createdAt')
      .addGroupBy('r.updatedAt')
      .getRawOne();
    if (!row)
      throw new NotFoundException({
        code: 'ROLE_NOT_FOUND',
        message: 'Role not found or deleted.',
      });
    return row;
  }

  async listPrivileges() {
    const rows = await this.db
      .getRepository(PrivilegeEntity)
      .createQueryBuilder('p')
      .select('p.code', 'code')
      .addSelect('p.description', 'description')
      .addSelect('p.createdAt', 'created_at')
      .orderBy('p.code', 'ASC')
      .getRawMany();
    return { items: rows, total: rows.length, empty: rows.length === 0 };
  }

  private async resolvePrivilegeIds(
    codes: string[] | undefined,
    manager: EntityManager,
  ) {
    let selected = codes;
    if (!selected) {
      const config = await manager
        .getRepository(SystemConfigEntity)
        .findOne({ where: { configKey: 'DEFAULT_ROLE_PRIVILEGES' } });
      const defaultMode = config?.configValue || 'READ_ONLY';
      if (defaultMode !== 'READ_ONLY')
        throw new BadRequestException({
          code: 'DEFAULT_ROLE_PRIVILEGES_UNSUPPORTED',
          message: `Unsupported DEFAULT_ROLE_PRIVILEGES mode: ${String(defaultMode)}`,
        });
      selected = READ_ONLY_PRIVILEGES;
    }
    const unique = [...new Set(selected)];
    if (unique.length === 0) return [];
    const rows = await manager
      .getRepository(PrivilegeEntity)
      .find({ where: { code: In(unique) }, select: { id: true, code: true } });
    if (rows.length !== unique.length) {
      const found = new Set(rows.map((row) => row.code));
      throw new BadRequestException({
        code: 'PRIVILEGE_CODE_INVALID',
        message: 'One or more privilege codes do not exist.',
        details: { unknown: unique.filter((code) => !found.has(code)) },
      });
    }
    return rows.map((row) => row.id);
  }

  async create(dto: CreateRoleDto, actorId: string, ip?: string) {
    try {
      const id = await this.db.transaction(async (manager) => {
        const repo = manager.getRepository(RoleEntity);
        const role = await repo.save(
          repo.create({
            name: dto.name.trim(),
            code: dto.code.trim().toUpperCase(),
            description: dto.description.trim(),
            isSystem: false,
            isDeleted: false,
          }),
        );
        const privilegeIds = await this.resolvePrivilegeIds(
          dto.privileges,
          manager,
        );
        if (privilegeIds.length) {
          await manager
            .getRepository(RolePrivilegeEntity)
            .createQueryBuilder()
            .insert()
            .values(
              privilegeIds.map((privilegeId) => ({
                roleId: role.id,
                privilegeId,
              })),
            )
            .orIgnore()
            .execute();
        }
        await writeAudit(
          manager,
          actorId,
          'RoleCreated',
          'ROLE',
          role.id,
          { code: dto.code, privilegeCount: privilegeIds.length },
          ip,
        );
        return role.id;
      });
      return this.getById(id);
    } catch (error) {
      if (isUniqueViolation(error))
        throw new ConflictException({
          code: 'ROLE_CODE_ALREADY_EXISTS',
          message: 'A role with this code already exists.',
        });
      throw error;
    }
  }

  async update(id: string, dto: UpdateRoleDto, actorId: string, ip?: string) {
    try {
      await this.db.transaction(async (manager) => {
        const role = await manager
          .getRepository(RoleEntity)
          .createQueryBuilder('r')
          .where('r.id = :id', { id })
          .andWhere('r.isDeleted = FALSE')
          .setLock('pessimistic_write')
          .getOne();
        if (!role)
          throw new NotFoundException({
            code: 'ROLE_NOT_FOUND',
            message: 'Role not found or deleted.',
          });
        const privilegeIds = await this.resolvePrivilegeIds(
          dto.privileges,
          manager,
        );
        await manager
          .getRepository(RoleEntity)
          .createQueryBuilder()
          .update(RoleEntity)
          .set({
            name: dto.name.trim(),
            description: dto.description.trim(),
            updatedAt: () => 'NOW()',
          })
          .where('id = :id', { id })
          .execute();
        await manager
          .getRepository(RolePrivilegeEntity)
          .createQueryBuilder()
          .delete()
          .where('role_id = :id', { id })
          .execute();
        if (privilegeIds.length) {
          await manager
            .getRepository(RolePrivilegeEntity)
            .insert(
              privilegeIds.map((privilegeId) => ({ roleId: id, privilegeId })),
            );
        }
        await writeAudit(
          manager,
          actorId,
          'RoleUpdated',
          'ROLE',
          id,
          {
            fields: ['name', 'description', 'privileges'],
            privilegeCount: privilegeIds.length,
          },
          ip,
        );
      });
      const updatedRole = await this.getById(id);
      const assignedUsers = await this.db
        .getRepository(UserRoleEntity)
        .createQueryBuilder('ur')
        .select('ur.userId', 'user_id')
        .where('ur.roleId = :id', { id })
        .getRawMany<{ user_id: string }>();
      const affectedUserIds = assignedUsers.map((row) => row.user_id);
      for (let offset = 0; offset < affectedUserIds.length; offset += 500) {
        await this.realtime.publishToUsers(
          'identity.authorization.changed',
          affectedUserIds.slice(offset, offset + 500),
          {
            reason: 'ROLE_PRIVILEGES_CHANGED',
            roleId: id,
            roleCode: updatedRole.code,
          },
        );
      }
      return updatedRole;
    } catch (error) {
      if (isUniqueViolation(error))
        throw new ConflictException({
          code: 'ROLE_CODE_ALREADY_EXISTS',
          message: 'A role with this code already exists.',
        });
      throw error;
    }
  }

  async remove(id: string, actorId: string, ip?: string) {
    await this.db.transaction(async (manager) => {
      const role = await manager
        .getRepository(RoleEntity)
        .createQueryBuilder('r')
        .where('r.id = :id', { id })
        .andWhere('r.isDeleted = FALSE')
        .setLock('pessimistic_write')
        .getOne();
      if (!role)
        throw new NotFoundException({
          code: 'ROLE_NOT_FOUND',
          message: 'Role not found or already deleted.',
        });
      if (role.isSystem)
        throw new ConflictException({
          code: 'SYSTEM_ROLE_PROTECTED',
          message: 'Built-in system roles cannot be deleted.',
        });
      const assignments = await manager
        .getRepository(UserRoleEntity)
        .createQueryBuilder('ur')
        .where('ur.roleId = :id', { id })
        .getCount();
      if (assignments > 0)
        throw new ConflictException({
          code: 'ROLE_IN_USE',
          message: 'Remove this role from all users before deleting it.',
        });
      await manager
        .getRepository(RoleEntity)
        .createQueryBuilder()
        .update(RoleEntity)
        .set({ isDeleted: true, updatedAt: () => 'NOW()' })
        .where('id = :id', { id })
        .execute();
      await writeAudit(
        manager,
        actorId,
        'RoleDeleted',
        'ROLE',
        id,
        { code: role.code },
        ip,
      );
    });
    return { id, deleted: true };
  }
}
