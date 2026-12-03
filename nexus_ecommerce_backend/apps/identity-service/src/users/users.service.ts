import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager, In, IsNull } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import { DataEncryptionService } from '../common/data-encryption.service.js';
import {
  isUniqueViolation,
  writeAudit,
  writeOutbox,
} from '../common/audit.util.js';
import { IdentityRealtimePublisher } from '../common/identity-realtime.publisher.js';
import {
  AuthSessionEntity,
  RoleEntity,
  SellerUpgradeRequestEntity,
  SystemConfigEntity,
  UserAddressEntity,
  UserEntity,
  UserReputationSummaryEntity,
  UserRoleEntity,
} from '../database/entities/identity.entities.js';
import {
  UpdateProfileDto,
  CreateUserDto,
  ListUsersQueryDto,
  UpdateUserDto,
} from './dto/user.dto.js';
import {
  CreateUserAddressDto,
  UpdateUserAddressDto,
} from './dto/address.dto.js';

type UserRaw = {
  id: string;
  email: string;
  normalized_email: string;
  phone: string;
  full_name: string;
  identity_number_ciphertext: string;
  identity_number_hash: string;
  gender: string;
  address: string;
  date_of_birth: string;
  password_hash: string;
  status: string;
  failed_login_attempts: number;
  locked_until: Date | null;
  last_login_at: Date | null;
  created_at: Date;
  updated_at: Date;
  deleted_at: Date | null;
};

@Injectable()
export class UsersService {
  constructor(
    private readonly db: DataSource,
    private readonly encryption: DataEncryptionService,
    private readonly realtime: IdentityRealtimePublisher,
  ) {}

  private async roleCodes(
    userId: string,
    manager: EntityManager = this.db.manager,
  ): Promise<string[]> {
    const rows = await manager
      .getRepository(RoleEntity)
      .createQueryBuilder('r')
      .innerJoin(UserRoleEntity, 'ur', 'ur.roleId = r.id')
      .select('r.code', 'code')
      .where('ur.userId = :userId', { userId })
      .andWhere('r.isDeleted = FALSE')
      .orderBy('r.code', 'ASC')
      .getRawMany<{ code: string }>();
    return rows.map((row) => row.code);
  }

  private userQuery(manager: EntityManager, id: string) {
    return (
      manager
        .getRepository(UserEntity)
        .createQueryBuilder('u')
        .select('u.id', 'id')
        .addSelect('u.email', 'email')
        .addSelect('u.normalizedEmail', 'normalized_email')
        .addSelect('u.phone', 'phone')
        .addSelect('u.fullName', 'full_name')
        .addSelect('u.identityNumberCiphertext', 'identity_number_ciphertext')
        .addSelect('u.identityNumberHash', 'identity_number_hash')
        .addSelect('u.gender', 'gender')
        .addSelect('u.address', 'address')
        // Keep DATE values timezone-free in raw query results and API responses.
        .addSelect("TO_CHAR(u.dateOfBirth, 'YYYY-MM-DD')", 'date_of_birth')
        .addSelect('u.passwordHash', 'password_hash')
        .addSelect('u.status', 'status')
        .addSelect('u.failedLoginAttempts', 'failed_login_attempts')
        .addSelect('u.lockedUntil', 'locked_until')
        .addSelect('u.lastLoginAt', 'last_login_at')
        .addSelect('u.createdAt', 'created_at')
        .addSelect('u.updatedAt', 'updated_at')
        .addSelect('u.deletedAt', 'deleted_at')
        .where('u.id = :id', { id })
    );
  }

  private mapUser(row: UserRaw, roles: string[]) {
    return {
      id: row.id,
      fullName: row.full_name,
      email: row.email,
      phone: row.phone,
      identityNumber: this.encryption.decrypt(row.identity_number_ciphertext),
      gender: row.gender,
      address: row.address,
      dateOfBirth: row.date_of_birth,
      status: row.status,
      roles,
      lastLoginAt: row.last_login_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  async getById(id: string) {
    const row = await this.userQuery(this.db.manager, id)
      .andWhere('u.deletedAt IS NULL')
      .andWhere("u.status <> 'DELETED'")
      .getRawOne<UserRaw>();
    if (!row)
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        message: 'User not found or unavailable.',
      });
    return this.mapUser(row, await this.roleCodes(id));
  }

  async list(query: ListUsersQueryDto) {
    const page = Math.max(1, Number(query.page) || 1);
    // Respect the page size chosen by the frontend while enforcing a bounded limit.
    // ListUsersQueryDto rejects values outside 1..100; this fallback also protects
    // direct service calls that bypass Nest's global ValidationPipe.
    const requestedLimit = Number(query.limit);
    const limit =
      Number.isInteger(requestedLimit) && requestedLimit >= 1
        ? Math.min(requestedLimit, 100)
        : 10;
    const searchTerm = (
      query.search?.trim() ||
      query.query?.trim() ||
      ''
    ).slice(0, 200);
    const sortMap: Record<string, string> = {
      fullName: 'u.fullName',
      email: 'u.email',
      phone: 'u.phone',
      createdAt: 'u.createdAt',
      status: 'u.status',
    };
    const sortColumn = sortMap[query.sortBy || 'fullName'] || 'u.fullName';
    const sortOrder = query.sortOrder === 'DESC' ? 'DESC' : 'ASC';
    const base = this.db.getRepository(UserEntity).createQueryBuilder('u');
    if (!query.status)
      base.andWhere('u.deletedAt IS NULL').andWhere("u.status <> 'DELETED'");
    else base.andWhere('u.status = :status', { status: query.status });
    if (query.gender)
      base.andWhere('u.gender = :gender', { gender: query.gender });
    if (searchTerm) {
      base.andWhere(
        '(u.fullName ILIKE :search OR u.email ILIKE :search OR u.phone ILIKE :search)',
        { search: `%${searchTerm}%` },
      );
    }
    const total = await base.clone().getCount();
    const rows = await base
      .clone()
      .select('u.id', 'id')
      .addSelect('u.email', 'email')
      .addSelect('u.normalizedEmail', 'normalized_email')
      .addSelect('u.phone', 'phone')
      .addSelect('u.fullName', 'full_name')
      .addSelect('u.identityNumberCiphertext', 'identity_number_ciphertext')
      .addSelect('u.identityNumberHash', 'identity_number_hash')
      .addSelect('u.gender', 'gender')
      .addSelect('u.address', 'address')
      // Keep DATE values timezone-free in raw query results and API responses.
      .addSelect("TO_CHAR(u.dateOfBirth, 'YYYY-MM-DD')", 'date_of_birth')
      .addSelect('u.passwordHash', 'password_hash')
      .addSelect('u.status', 'status')
      .addSelect('u.failedLoginAttempts', 'failed_login_attempts')
      .addSelect('u.lockedUntil', 'locked_until')
      .addSelect('u.lastLoginAt', 'last_login_at')
      .addSelect('u.createdAt', 'created_at')
      .addSelect('u.updatedAt', 'updated_at')
      .addSelect('u.deletedAt', 'deleted_at')
      // A unique secondary sort keeps consecutive pages deterministic when names/fields tie.
      .orderBy(sortColumn, sortOrder)
      .addOrderBy('u.id', 'ASC')
      .take(limit)
      .skip((page - 1) * limit)
      .getRawMany<UserRaw>();
    const data = await Promise.all(
      rows.map(async (row) => this.mapUser(row, await this.roleCodes(row.id))),
    );
    return {
      items: data,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      empty: data.length === 0,
    };
  }

  async createByAdmin(dto: CreateUserDto, actorId: string, ip?: string) {
    return this.createUser(dto, actorId, ip, 'AdminCreateUser');
  }

  private async createUser(
    dto: CreateUserDto,
    actorId: string | null,
    ip: string | undefined,
    eventName: string,
  ) {
    const email = dto.email.trim();
    const normalizedEmail = email.toLowerCase();
    const passwordHash = await bcrypt.hash(dto.password, 12);
    try {
      const id = await this.db.transaction(async (manager) => {
        const userRepo = manager.getRepository(UserEntity);
        const created = await userRepo.save(
          userRepo.create({
            email,
            normalizedEmail,
            phone: dto.phone.trim(),
            fullName: dto.fullName.trim(),
            identityNumberCiphertext: this.encryption.encrypt(
              dto.identityNumber,
            ),
            identityNumberHash: this.encryption.hashIdentity(
              dto.identityNumber,
            ),
            gender: dto.gender,
            address: dto.address.trim(),
            dateOfBirth: dto.dateOfBirth,
            passwordHash,
            status: 'ACTIVE',
            failedLoginAttempts: 0,
            lockedUntil: null,
            lastLoginAt: null,
            deletedAt: null,
          }),
        );
        const config = await manager
          .getRepository(SystemConfigEntity)
          .findOne({ where: { configKey: 'DEFAULT_USER_ROLE' } });
        const roleCode = config?.configValue || 'BUYER';
        const role = await manager
          .getRepository(RoleEntity)
          .findOne({ where: { code: String(roleCode), isDeleted: false } });
        if (!role)
          throw new Error(
            `Default role ${String(roleCode)} is missing. Run identity seed first.`,
          );
        await manager
          .getRepository(UserRoleEntity)
          .insert({ userId: created.id, roleId: role.id, assignedBy: actorId });
        await manager
          .getRepository(UserReputationSummaryEntity)
          .createQueryBuilder()
          .insert()
          .values({ userId: created.id, score: '50', trustLevel: 'STANDARD' })
          .orIgnore()
          .execute();
        await writeAudit(
          manager,
          actorId,
          eventName,
          'USER',
          created.id,
          { email: normalizedEmail },
          ip,
        );
        await writeOutbox(manager, 'UserRegistered', 'USER', created.id, {
          userId: created.id,
          email: normalizedEmail,
        });
        return created.id;
      });
      return this.getById(id);
    } catch (error) {
      if (isUniqueViolation(error))
        throw new ConflictException({
          code: 'USER_ALREADY_EXISTS',
          message: 'Email, phone, or identity number is already registered.',
        });
      throw error;
    }
  }

  async updateProfile(
    id: string,
    dto: UpdateProfileDto,
    actorId: string,
    ip?: string,
    isAdmin = false,
  ) {
    const email = dto.email.trim();
    try {
      const updatedRow = await this.db.transaction(async (manager) => {
        const update = await manager
          .getRepository(UserEntity)
          .createQueryBuilder()
          .update(UserEntity)
          .set({
            email,
            normalizedEmail: email.toLowerCase(),
            fullName: dto.fullName.trim(),
            dateOfBirth: dto.dateOfBirth,
            gender: dto.gender,
            address: dto.address.trim(),
            updatedAt: () => 'NOW()',
          })
          .where('id = :id', { id })
          .andWhere('deleted_at IS NULL')
          .andWhere("status <> 'DELETED'")
          .execute();
        if (!update.affected)
          throw new NotFoundException({
            code: 'USER_NOT_FOUND',
            message: 'User not found or already deleted.',
          });
        const row = await this.userQuery(manager, id).getRawOne<UserRaw>();
        if (!row)
          throw new NotFoundException({
            code: 'USER_NOT_FOUND',
            message: 'User not found or already deleted.',
          });
        await writeAudit(
          manager,
          actorId,
          'UserUpdated',
          'USER',
          id,
          { fields: ['email', 'fullName', 'dateOfBirth', 'gender', 'address'] },
          ip,
        );
        await writeOutbox(manager, 'UserUpdated', 'USER', id, {
          userId: id,
          status: row.status,
        });
        return row;
      });
      await this.realtime.publishToUser('identity.profile.updated', id, {
        userId: id,
        fields: ['email', 'fullName', 'dateOfBirth', 'gender', 'address'],
        updatedBy: actorId,
        isAdmin,
      });
      return this.mapUser(updatedRow, await this.roleCodes(id));
    } catch (error) {
      if (isUniqueViolation(error))
        throw new ConflictException({
          code: 'EMAIL_ALREADY_EXISTS',
          message: 'Email is already in use.',
        });
      throw error;
    }
  }

  async adminUpdate(
    id: string,
    dto: UpdateUserDto,
    actorId: string,
    ip?: string,
  ) {
    const current = await this.userQuery(this.db.manager, id)
      .andWhere('u.deletedAt IS NULL')
      .getRawOne<UserRaw>();
    if (!current)
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        message: 'User not found or already deleted.',
      });
    const merged: UpdateProfileDto = {
      fullName: dto.fullName ?? current.full_name,
      dateOfBirth: dto.dateOfBirth
        ? String(dto.dateOfBirth).slice(0, 10)
        : String(current.date_of_birth).slice(0, 10),
      gender: dto.gender ?? current.gender,
      address: dto.address ?? current.address,
      email: dto.email ?? current.email,
    };
    try {
      const updatedRow = await this.db.transaction(async (manager) => {
        const updateData: Partial<UserEntity> = {
          email: merged.email.trim(),
          normalizedEmail: merged.email.trim().toLowerCase(),
          fullName: merged.fullName.trim(),
          dateOfBirth: merged.dateOfBirth,
          gender: merged.gender,
          address: merged.address.trim(),
          updatedAt: new Date(),
        };
        if (dto.status) updateData.status = dto.status;
        const result = await manager
          .getRepository(UserEntity)
          .createQueryBuilder()
          .update(UserEntity)
          .set(updateData)
          .where('id = :id', { id })
          .andWhere('deleted_at IS NULL')
          .execute();
        if (!result.affected)
          throw new NotFoundException({
            code: 'USER_NOT_FOUND',
            message: 'User not found.',
          });
        const row = await this.userQuery(manager, id).getRawOne<UserRaw>();
        if (!row)
          throw new NotFoundException({
            code: 'USER_NOT_FOUND',
            message: 'User not found.',
          });
        await writeAudit(
          manager,
          actorId,
          'UserUpdated',
          'USER',
          id,
          { fields: Object.keys(dto) },
          ip,
        );
        await writeOutbox(manager, 'UserUpdated', 'USER', id, {
          userId: id,
          status: row.status,
        });
        return row;
      });
      await this.realtime.publishToUser('identity.profile.updated', id, {
        userId: id,
        fields: Object.keys(dto),
        updatedBy: actorId,
        isAdmin: true,
      });
      if (dto.status) {
        await this.realtime.publishToUser(
          'identity.authorization.changed',
          id,
          { reason: 'ACCOUNT_STATUS_CHANGED', status: dto.status },
        );
      }
      return this.mapUser(updatedRow, await this.roleCodes(id));
    } catch (error) {
      if (isUniqueViolation(error))
        throw new ConflictException({
          code: 'EMAIL_ALREADY_EXISTS',
          message: 'Email is already in use.',
        });
      throw error;
    }
  }

  async remove(id: string, actorId: string, ip?: string) {
    const user = await this.db.getRepository(UserEntity).findOne({
      where: { id, deletedAt: IsNull() },
      select: { id: true, email: true },
    });
    if (!user)
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        message: 'User does not exist or has already been deleted.',
      });
    const softDelete = await this.configValue<boolean>(
      'USER_SOFT_DELETE',
      true,
    );
    try {
      await this.db.transaction(async (manager) => {
        await manager
          .getRepository(AuthSessionEntity)
          .createQueryBuilder()
          .update(AuthSessionEntity)
          .set({ revokedAt: () => 'COALESCE(revoked_at, NOW())' })
          .where('user_id = :id AND revoked_at IS NULL', { id })
          .execute();
        if (softDelete) {
          await manager
            .getRepository(UserEntity)
            .createQueryBuilder()
            .update(UserEntity)
            .set({
              status: 'DELETED',
              deletedAt: () => 'NOW()',
              updatedAt: () => 'NOW()',
            })
            .where('id = :id', { id })
            .execute();
        } else {
          await manager.getRepository(UserEntity).delete({ id });
        }
        await writeAudit(
          manager,
          actorId,
          'UserDeleted',
          'USER',
          id,
          { email: user.email, softDelete },
          ip,
        );
        await writeOutbox(manager, 'UserDeleted', 'USER', id, {
          userId: id,
        });
      });
    } catch (error) {
      if (
        error &&
        typeof error === 'object' &&
        'code' in error &&
        (error as { code: string }).code === '23503'
      ) {
        throw new ConflictException({
          code: 'USER_HAS_REPUTATION_HISTORY',
          message:
            'This user has retained reputation/transaction history and cannot be hard-deleted. Enable USER_SOFT_DELETE.',
        });
      }
      throw error;
    }
    await this.realtime.publishToUser('identity.sessions.revoked', id, {
      reason: 'USER_DELETED',
    });
    await this.realtime.publishToUser('identity.authorization.changed', id, {
      reason: 'USER_DELETED',
    });
    return { id, deleted: true, softDelete };
  }

  async adminChangePassword(
    id: string,
    newPassword: string,
    actorId: string,
    ip?: string,
  ) {
    const user = await this.db
      .getRepository(UserEntity)
      .findOne({ where: { id, deletedAt: IsNull() }, select: { id: true } });
    if (!user)
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        message: 'User not found.',
      });
    const passwordHash = await bcrypt.hash(newPassword, 12);
    await this.db.transaction(async (manager) => {
      await manager
        .getRepository(UserEntity)
        .createQueryBuilder()
        .update(UserEntity)
        .set({
          passwordHash,
          failedLoginAttempts: 0,
          lockedUntil: null,
          updatedAt: () => 'NOW()',
        })
        .where('id = :id', { id })
        .execute();
      await manager
        .getRepository(AuthSessionEntity)
        .createQueryBuilder()
        .update(AuthSessionEntity)
        .set({ revokedAt: () => 'COALESCE(revoked_at, NOW())' })
        .where('user_id = :id AND revoked_at IS NULL', { id })
        .execute();
      await writeAudit(
        manager,
        actorId,
        'AdminChangedUserPassword',
        'USER',
        id,
        {},
        ip,
      );
      await writeOutbox(manager, 'UserPasswordChanged', 'USER', id, {
        userId: id,
        changedBy: actorId,
      });
    });
    await this.realtime.publishToUser('identity.sessions.revoked', id, {
      reason: 'ADMIN_PASSWORD_CHANGED',
    });
    return {
      id,
      message: 'User password changed. The user must log in again.',
    };
  }

  async changeOwnPassword(
    id: string,
    sessionId: string,
    newPassword: string,
    ip?: string,
  ) {
    const user = await this.db.getRepository(UserEntity).findOne({
      where: { id, deletedAt: IsNull() },
      select: { passwordHash: true },
    });
    if (!user)
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        message: 'User not found.',
      });
    if (await bcrypt.compare(newPassword, user.passwordHash))
      throw new BadRequestException({
        code: 'PASSWORD_UNCHANGED',
        message: 'New password must be different from the current password.',
      });
    const passwordHash = await bcrypt.hash(newPassword, 12);
    await this.db.transaction(async (manager) => {
      await manager
        .getRepository(UserEntity)
        .createQueryBuilder()
        .update(UserEntity)
        .set({ passwordHash, updatedAt: () => 'NOW()' })
        .where('id = :id', { id })
        .execute();
      await manager
        .getRepository(AuthSessionEntity)
        .createQueryBuilder()
        .update(AuthSessionEntity)
        .set({ revokedAt: () => 'NOW()' })
        .where('user_id = :id AND id <> :sessionId AND revoked_at IS NULL', {
          id,
          sessionId,
        })
        .execute();
      await writeAudit(manager, id, 'UserPasswordChanged', 'USER', id, {}, ip);
      await writeOutbox(manager, 'UserPasswordChanged', 'USER', id, {
        userId: id,
      });
    });
    await this.realtime.publishToUser('identity.sessions.revoked', id, {
      reason: 'PASSWORD_CHANGED',
      exceptSessionId: sessionId,
    });
    return {
      message:
        'Password changed successfully. Other sessions have been revoked.',
    };
  }

  async assignRoles(
    userId: string,
    roleIds: string[],
    actorId: string,
    ip?: string,
  ) {
    const user = await this.db.getRepository(UserEntity).findOne({
      where: { id: userId, deletedAt: IsNull() },
      select: { id: true },
    });
    if (!user)
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        message: 'User not found.',
      });
    const uniqueRoleIds = [...new Set(roleIds)];
    await this.db.transaction(async (manager) => {
      let requestedRoles: Array<{ id: string; code: string }> = [];
      if (uniqueRoleIds.length) {
        requestedRoles = await manager.getRepository(RoleEntity).find({
          where: { id: In(uniqueRoleIds), isDeleted: false },
          select: { id: true, code: true },
        });
        if (requestedRoles.length !== uniqueRoleIds.length)
          throw new BadRequestException({
            code: 'ROLE_ID_INVALID',
            message: 'One or more role IDs do not exist or are deleted.',
          });
      }
      const requestedCodes = new Set(requestedRoles.map((role) => role.code));
      const currentRoles = await this.roleCodes(userId, manager);
      const alreadySeller = currentRoles.includes('SELLER');
      if (requestedCodes.has('SELLER') && !alreadySeller) {
        const approved = await manager
          .getRepository(SellerUpgradeRequestEntity)
          .findOne({
            where: { userId, status: 'APPROVED' },
            select: { id: true },
          });
        if (!approved)
          throw new ForbiddenException({
            code: 'SELLER_ROLE_REQUIRES_APPROVED_APPLICATION',
            message:
              'SELLER role can only be assigned after an approved seller upgrade request.',
          });
      }
      const effectiveRoleIds = [...uniqueRoleIds];
      if (requestedCodes.has('SELLER')) {
        const buyerRole = await manager.getRepository(RoleEntity).findOne({
          where: { code: 'BUYER', isDeleted: false },
          select: { id: true },
        });
        if (!buyerRole)
          throw new ConflictException({
            code: 'BUYER_ROLE_NOT_CONFIGURED',
            message: 'BUYER role is not configured.',
          });
        if (!effectiveRoleIds.includes(buyerRole.id))
          effectiveRoleIds.push(buyerRole.id);
      }
      await manager.getRepository(UserRoleEntity).delete({ userId });
      if (effectiveRoleIds.length) {
        await manager.getRepository(UserRoleEntity).insert(
          effectiveRoleIds.map((roleId) => ({
            userId,
            roleId,
            assignedBy: actorId,
          })),
        );
      }
      const resultingRoles = requestedRoles.map((role) => role.code);
      if (requestedCodes.has('SELLER') && !resultingRoles.includes('BUYER'))
        resultingRoles.push('BUYER');
      await writeAudit(
        manager,
        actorId,
        'UserRoleAssigned',
        'USER',
        userId,
        { roleIds: effectiveRoleIds, roles: resultingRoles },
        ip,
      );
      await writeOutbox(manager, 'UserRoleAssigned', 'USER', userId, {
        userId,
        roleIds: effectiveRoleIds,
        roles: resultingRoles,
        assignedBy: actorId,
      });
    });
    const roles = await this.roleCodes(userId);
    await this.realtime.publishToUser(
      'identity.authorization.changed',
      userId,
      {
        reason: 'USER_ROLES_CHANGED',
        roles,
      },
    );
    return { userId, roles };
  }

  private mapAddress(row: UserAddressEntity) {
    return {
      id: row.id,
      label: row.label,
      recipientName: row.recipientName,
      phone: row.phone,
      addressLine1: row.addressLine1,
      addressLine2: row.addressLine2,
      ward: row.ward,
      district: row.district,
      province: row.province,
      postalCode: row.postalCode,
      countryCode: row.countryCode,
      isDefault: row.isDefault,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  private async lockActiveUser(manager: EntityManager, userId: string) {
    const user = await manager
      .getRepository(UserEntity)
      .createQueryBuilder('u')
      .select(['u.id'])
      .where('u.id = :userId', { userId })
      .andWhere("u.status = 'ACTIVE'")
      .andWhere('u.deletedAt IS NULL')
      .setLock('pessimistic_write')
      .getOne();
    if (!user)
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        message: 'User not found or unavailable.',
      });
  }

  async listOwnAddresses(userId: string) {
    const user = await this.db
      .getRepository(UserEntity)
      .createQueryBuilder('u')
      .select(['u.id'])
      .where('u.id = :userId', { userId })
      .andWhere('u.deletedAt IS NULL')
      .andWhere("u.status <> 'DELETED'")
      .getOne();
    if (!user)
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        message: 'User not found or unavailable.',
      });
    const rows = await this.db
      .getRepository(UserAddressEntity)
      .createQueryBuilder('a')
      .where('a.userId = :userId', { userId })
      .andWhere('a.deletedAt IS NULL')
      .orderBy('a.isDefault', 'DESC')
      .addOrderBy('a.createdAt', 'DESC')
      .getMany();
    const items = rows.map((row) => this.mapAddress(row));
    return { items, total: items.length, empty: items.length === 0 };
  }

  async createOwnAddress(
    userId: string,
    dto: CreateUserAddressDto,
    ip?: string,
  ) {
    const created = await this.db.transaction(async (manager) => {
      await this.lockActiveUser(manager, userId);
      const addressRepo = manager.getRepository(UserAddressEntity);
      const existingCount = await addressRepo
        .createQueryBuilder('a')
        .where('a.userId = :userId', { userId })
        .andWhere('a.deletedAt IS NULL')
        .getCount();
      const makeDefault = dto.isDefault === true || existingCount === 0;
      if (makeDefault)
        await addressRepo
          .createQueryBuilder()
          .update(UserAddressEntity)
          .set({ isDefault: false, updatedAt: () => 'NOW()' })
          .where('user_id = :userId AND deleted_at IS NULL', { userId })
          .execute();
      const row = await addressRepo.save(
        addressRepo.create({
          userId,
          label: dto.label?.trim() || 'Home',
          recipientName: dto.recipientName.trim(),
          phone: dto.phone.trim(),
          addressLine1: dto.addressLine1.trim(),
          addressLine2: dto.addressLine2?.trim() || null,
          ward: dto.ward?.trim() || null,
          district: dto.district?.trim() || null,
          province: dto.province.trim(),
          postalCode: dto.postalCode?.trim() || null,
          countryCode: (dto.countryCode || 'VN').trim().toUpperCase(),
          isDefault: makeDefault,
          deletedAt: null,
        }),
      );
      await writeAudit(
        manager,
        userId,
        'UserAddressCreated',
        'USER_ADDRESS',
        row.id,
        { isDefault: makeDefault },
        ip,
      );
      return row;
    });
    await this.realtime.publishToUser('identity.address.changed', userId, {
      addressId: created.id,
      action: 'CREATED',
    });
    return this.mapAddress(created);
  }

  async updateOwnAddress(
    userId: string,
    addressId: string,
    dto: UpdateUserAddressDto,
    ip?: string,
  ) {
    const fieldMap: Array<
      [
        keyof UpdateUserAddressDto,
        keyof UserAddressEntity,
        (value: unknown) => unknown,
      ]
    > = [
      ['label', 'label', (v) => (typeof v === 'string' ? v.trim() : v)],
      [
        'recipientName',
        'recipientName',
        (v) => (typeof v === 'string' ? v.trim() : v),
      ],
      ['phone', 'phone', (v) => (typeof v === 'string' ? v.trim() : v)],
      [
        'addressLine1',
        'addressLine1',
        (v) => (typeof v === 'string' ? v.trim() : v),
      ],
      [
        'addressLine2',
        'addressLine2',
        (v) => (typeof v === 'string' ? v.trim() || null : v),
      ],
      ['ward', 'ward', (v) => (typeof v === 'string' ? v.trim() || null : v)],
      [
        'district',
        'district',
        (v) => (typeof v === 'string' ? v.trim() || null : v),
      ],
      ['province', 'province', (v) => (typeof v === 'string' ? v.trim() : v)],
      [
        'postalCode',
        'postalCode',
        (v) => (typeof v === 'string' ? v.trim() || null : v),
      ],
      [
        'countryCode',
        'countryCode',
        (v) => (typeof v === 'string' ? v.trim().toUpperCase() : v),
      ],
      ['isDefault', 'isDefault', (v) => v],
    ];
    const selected = fieldMap.filter(
      ([dtoField]) => dto[dtoField] !== undefined,
    );
    if (!selected.length)
      throw new BadRequestException({
        code: 'ADDRESS_UPDATE_EMPTY',
        message: 'Provide at least one address field to update.',
      });

    const updated = await this.db.transaction(async (manager) => {
      await this.lockActiveUser(manager, userId);
      const repo = manager.getRepository(UserAddressEntity);
      const current = await repo
        .createQueryBuilder('a')
        .select(['a.id', 'a.isDefault'])
        .where('a.id = :addressId AND a.userId = :userId', {
          addressId,
          userId,
        })
        .andWhere('a.deletedAt IS NULL')
        .setLock('pessimistic_write')
        .getOne();
      if (!current)
        throw new NotFoundException({
          code: 'ADDRESS_NOT_FOUND',
          message: 'Address not found.',
        });
      if (dto.isDefault === true) {
        await repo
          .createQueryBuilder()
          .update(UserAddressEntity)
          .set({ isDefault: false, updatedAt: () => 'NOW()' })
          .where(
            'user_id = :userId AND deleted_at IS NULL AND id <> :addressId',
            { userId, addressId },
          )
          .execute();
      }
      const patch: Partial<UserAddressEntity> = {};
      for (const [dtoField, entityField, transform] of selected) {
        (patch as unknown as Record<string, unknown>)[entityField as string] =
          transform(dto[dtoField]);
      }
      patch.updatedAt = new Date();
      const result = await repo
        .createQueryBuilder()
        .update(UserAddressEntity)
        .set(patch)
        .where('id = :addressId AND user_id = :userId AND deleted_at IS NULL', {
          addressId,
          userId,
        })
        .execute();
      if (!result.affected)
        throw new NotFoundException({
          code: 'ADDRESS_NOT_FOUND',
          message: 'Address not found.',
        });
      const row = await repo.findOne({
        where: { id: addressId, userId, deletedAt: IsNull() },
      });
      if (!row)
        throw new NotFoundException({
          code: 'ADDRESS_NOT_FOUND',
          message: 'Address not found.',
        });
      await writeAudit(
        manager,
        userId,
        'UserAddressUpdated',
        'USER_ADDRESS',
        addressId,
        { fields: selected.map(([field]) => field) },
        ip,
      );
      return row;
    });
    await this.realtime.publishToUser('identity.address.changed', userId, {
      addressId: updated.id,
      action: 'UPDATED',
    });
    return this.mapAddress(updated);
  }

  async deleteOwnAddress(userId: string, addressId: string, ip?: string) {
    const result = await this.db.transaction(async (manager) => {
      await this.lockActiveUser(manager, userId);
      const repo = manager.getRepository(UserAddressEntity);
      const row = await repo
        .createQueryBuilder('a')
        .where('a.id = :addressId AND a.userId = :userId', {
          addressId,
          userId,
        })
        .andWhere('a.deletedAt IS NULL')
        .setLock('pessimistic_write')
        .getOne();
      if (!row)
        throw new NotFoundException({
          code: 'ADDRESS_NOT_FOUND',
          message: 'Address not found.',
        });
      await repo
        .createQueryBuilder()
        .update(UserAddressEntity)
        .set({
          isDefault: false,
          deletedAt: () => 'NOW()',
          updatedAt: () => 'NOW()',
        })
        .where('id = :addressId AND user_id = :userId', { addressId, userId })
        .execute();
      if (row.isDefault) {
        const fallback = await repo
          .createQueryBuilder('a')
          .where('a.userId = :userId', { userId })
          .andWhere('a.deletedAt IS NULL')
          .orderBy('a.createdAt', 'DESC')
          .setLock('pessimistic_write')
          .getOne();
        if (fallback)
          await repo
            .createQueryBuilder()
            .update(UserAddressEntity)
            .set({ isDefault: true, updatedAt: () => 'NOW()' })
            .where('id = :id', { id: fallback.id })
            .execute();
      }
      await writeAudit(
        manager,
        userId,
        'UserAddressDeleted',
        'USER_ADDRESS',
        addressId,
        { wasDefault: row.isDefault },
        ip,
      );
      return { id: addressId, deleted: true };
    });
    await this.realtime.publishToUser('identity.address.changed', userId, {
      addressId,
      action: 'DELETED',
    });
    return result;
  }

  private async configValue<T>(key: string, fallback: T): Promise<T> {
    const row = await this.db
      .getRepository(SystemConfigEntity)
      .findOne({ where: { configKey: key } });
    return (row?.configValue ?? fallback) as T;
  }
}
