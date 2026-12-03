import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  isUniqueViolation,
  writeAudit,
  writeOutbox,
} from '../common/audit.util.js';
import { IdentityRealtimePublisher } from '../common/identity-realtime.publisher.js';
import {
  RoleEntity,
  SellerUpgradeRequestEntity,
  UserEntity,
  UserRoleEntity,
} from '../database/entities/identity.entities.js';
import {
  CreateSellerUpgradeRequestDto,
  ListSellerUpgradeRequestsDto,
} from './dto/seller-application.dto.js';

type RequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
type RequestRow = SellerUpgradeRequestEntity | Record<string, any>;

@Injectable()
export class SellerApplicationsService {
  constructor(
    private readonly db: DataSource,
    private readonly realtime: IdentityRealtimePublisher,
  ) {}

  private field(row: RequestRow, camel: string, snake: string) {
    const record = row as Record<string, any>;
    return Object.prototype.hasOwnProperty.call(record, camel)
      ? record[camel]
      : record[snake];
  }

  private mapOwn(row: RequestRow) {
    return {
      id: this.field(row, 'id', 'id'),
      shopName: this.field(row, 'shopName', 'shop_name'),
      shopDescription: this.field(row, 'shopDescription', 'shop_description'),
      status: this.field(row, 'status', 'status') as RequestStatus,
      submittedAt: this.field(row, 'submittedAt', 'submitted_at'),
      reviewedAt: this.field(row, 'reviewedAt', 'reviewed_at'),
      decisionReason: this.field(row, 'decisionReason', 'decision_reason'),
      reviewedBy: this.field(row, 'reviewedBy', 'reviewed_by'),
      createdAt: this.field(row, 'createdAt', 'created_at'),
      updatedAt: this.field(row, 'updatedAt', 'updated_at'),
    };
  }

  private mapAdmin(row: Record<string, any>) {
    return {
      ...this.mapOwn(row),
      applicant: {
        id: row.user_id,
        fullName: row.applicant_name,
        email: row.applicant_email,
        status: row.applicant_status,
      },
    };
  }

  async create(
    userId: string,
    dto: CreateSellerUpgradeRequestDto,
    ip?: string,
  ) {
    try {
      const result = await this.db.transaction(async (manager) => {
        const user = await manager
          .getRepository(UserEntity)
          .createQueryBuilder('u')
          .where('u.id = :userId', { userId })
          .setLock('pessimistic_write')
          .getOne();
        if (!user || user.deletedAt || user.status !== 'ACTIVE') {
          throw new NotFoundException({
            code: 'USER_NOT_FOUND',
            message: 'An active account is required to apply as a seller.',
          });
        }
        const roles = await manager
          .getRepository(RoleEntity)
          .createQueryBuilder('r')
          .innerJoin(UserRoleEntity, 'ur', 'ur.roleId = r.id')
          .select('r.code', 'code')
          .where('ur.userId = :userId', { userId })
          .andWhere('r.isDeleted = FALSE')
          .getRawMany<{ code: string }>();
        const roleCodes = roles.map((row) => row.code);
        if (roleCodes.includes('SELLER'))
          throw new ConflictException({
            code: 'SELLER_ROLE_ALREADY_ASSIGNED',
            message: 'This account is already approved as a seller.',
          });
        if (!roleCodes.includes('BUYER'))
          throw new ForbiddenException({
            code: 'BUYER_ROLE_REQUIRED',
            message:
              'Only a buyer account can submit a seller upgrade request.',
          });
        const pending = await manager
          .getRepository(SellerUpgradeRequestEntity)
          .findOne({
            where: { userId, status: 'PENDING' },
            select: { id: true },
          });
        if (pending)
          throw new ConflictException({
            code: 'SELLER_REQUEST_ALREADY_PENDING',
            message: 'There is already a pending seller upgrade request.',
            details: { requestId: pending.id },
          });
        const repo = manager.getRepository(SellerUpgradeRequestEntity);
        const request = await repo.save(
          repo.create({
            userId,
            shopName: dto.shopName.trim(),
            shopDescription: dto.shopDescription?.trim() || null,
            status: 'PENDING',
            reviewedAt: null,
            reviewedBy: null,
            decisionReason: null,
          }),
        );
        await writeAudit(
          manager,
          userId,
          'SellerUpgradeRequested',
          'SELLER_UPGRADE_REQUEST',
          request.id,
          { shopName: request.shopName },
          ip,
        );
        await writeOutbox(
          manager,
          'SellerUpgradeRequested',
          'SELLER_UPGRADE_REQUEST',
          request.id,
          { requestId: request.id, userId, shopName: request.shopName },
        );
        return this.mapOwn(request);
      });
      await this.realtime.publishToRoles(
        'identity.seller-upgrade.requested',
        ['ADMIN', 'SUPPORT_STAFF'],
        {
          requestId: result.id,
          applicantUserId: userId,
          shopName: result.shopName,
          status: 'PENDING',
        },
        [userId],
      );
      return result;
    } catch (error) {
      if (isUniqueViolation(error))
        throw new ConflictException({
          code: 'SELLER_REQUEST_ALREADY_PENDING',
          message: 'There is already a pending seller upgrade request.',
        });
      throw error;
    }
  }

  async listOwn(
    userId: string,
    statusInput?: string,
    pageInput?: string,
    limitInput?: string,
  ) {
    const page = Math.max(1, Number(pageInput) || 1);
    const limit = Math.min(100, Math.max(1, Number(limitInput) || 20));
    const status = statusInput as RequestStatus | undefined;
    const query = this.db
      .getRepository(SellerUpgradeRequestEntity)
      .createQueryBuilder('r')
      .where('r.userId = :userId', { userId });
    if (status) query.andWhere('r.status = :status', { status });
    const total = await query.clone().getCount();
    const rows = await query
      .orderBy('r.submittedAt', 'DESC')
      .addOrderBy('r.id', 'DESC')
      .take(limit)
      .skip((page - 1) * limit)
      .getMany();
    const items = rows.map((row) => this.mapOwn(row));
    return {
      items,
      status: status ?? null,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      empty: items.length === 0,
    };
  }

  async cancelOwn(userId: string, requestId: string, ip?: string) {
    const result = await this.db.transaction(async (manager) => {
      const repo = manager.getRepository(SellerUpgradeRequestEntity);
      const request = await repo
        .createQueryBuilder('r')
        .where('r.id = :requestId AND r.userId = :userId', {
          requestId,
          userId,
        })
        .setLock('pessimistic_write')
        .getOne();
      if (!request)
        throw new NotFoundException({
          code: 'SELLER_REQUEST_NOT_FOUND',
          message: 'Seller upgrade request was not found.',
        });
      if (request.status === 'CANCELLED')
        return { request: this.mapOwn(request), changed: false };
      if (request.status !== 'PENDING')
        throw new ConflictException({
          code: 'SELLER_REQUEST_NOT_PENDING',
          message: 'Only a pending request can be cancelled.',
        });
      await repo
        .createQueryBuilder()
        .update(SellerUpgradeRequestEntity)
        .set({ status: 'CANCELLED', updatedAt: () => 'NOW()' })
        .where('id = :requestId', { requestId })
        .execute();
      const updated = await repo.findOneByOrFail({ id: requestId });
      await writeAudit(
        manager,
        userId,
        'SellerUpgradeCancelled',
        'SELLER_UPGRADE_REQUEST',
        requestId,
        {},
        ip,
      );
      await writeOutbox(
        manager,
        'SellerUpgradeCancelled',
        'SELLER_UPGRADE_REQUEST',
        requestId,
        { requestId, userId },
      );
      return { request: this.mapOwn(updated), changed: true };
    });
    if (result.changed) {
      await this.realtime.publishToRoles(
        'identity.seller-upgrade.cancelled',
        ['ADMIN', 'SUPPORT_STAFF'],
        {
          requestId,
          applicantUserId: userId,
          status: 'CANCELLED',
        },
        [userId],
      );
    }
    return result.request;
  }

  async listForReview(query: ListSellerUpgradeRequestsDto) {
    const status = (query.status || 'PENDING') as RequestStatus;
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
    const base = this.db
      .getRepository(SellerUpgradeRequestEntity)
      .createQueryBuilder('r')
      .where('r.status = :status', { status });
    const total = await base.clone().getCount();
    const rows = await base
      .clone()
      .innerJoin(UserEntity, 'u', 'u.id = r.userId')
      .select('r.id', 'id')
      .addSelect('r.userId', 'user_id')
      .addSelect('r.shopName', 'shop_name')
      .addSelect('r.shopDescription', 'shop_description')
      .addSelect('r.status', 'status')
      .addSelect('r.submittedAt', 'submitted_at')
      .addSelect('r.reviewedAt', 'reviewed_at')
      .addSelect('r.decisionReason', 'decision_reason')
      .addSelect('r.reviewedBy', 'reviewed_by')
      .addSelect('r.createdAt', 'created_at')
      .addSelect('r.updatedAt', 'updated_at')
      .addSelect('u.fullName', 'applicant_name')
      .addSelect('u.email', 'applicant_email')
      .addSelect('u.status', 'applicant_status')
      .orderBy('r.submittedAt', 'ASC')
      .addOrderBy('r.id', 'ASC')
      .take(limit)
      .skip((page - 1) * limit)
      .getRawMany();
    const items = rows.map((row) => this.mapAdmin(row));
    return {
      items,
      status,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      empty: items.length === 0,
    };
  }

  async getForReview(requestId: string) {
    const row = await this.db
      .getRepository(SellerUpgradeRequestEntity)
      .createQueryBuilder('r')
      .innerJoin(UserEntity, 'u', 'u.id = r.userId')
      .select('r.id', 'id')
      .addSelect('r.userId', 'user_id')
      .addSelect('r.shopName', 'shop_name')
      .addSelect('r.shopDescription', 'shop_description')
      .addSelect('r.status', 'status')
      .addSelect('r.submittedAt', 'submitted_at')
      .addSelect('r.reviewedAt', 'reviewed_at')
      .addSelect('r.decisionReason', 'decision_reason')
      .addSelect('r.reviewedBy', 'reviewed_by')
      .addSelect('r.createdAt', 'created_at')
      .addSelect('r.updatedAt', 'updated_at')
      .addSelect('u.fullName', 'applicant_name')
      .addSelect('u.email', 'applicant_email')
      .addSelect('u.status', 'applicant_status')
      .where('r.id = :requestId', { requestId })
      .getRawOne();
    if (!row)
      throw new NotFoundException({
        code: 'SELLER_REQUEST_NOT_FOUND',
        message: 'Seller upgrade request was not found.',
      });
    return this.mapAdmin(row);
  }

  async approve(requestId: string, reviewerId: string, ip?: string) {
    const result = await this.db.transaction(async (manager) => {
      const repo = manager.getRepository(SellerUpgradeRequestEntity);
      const request = await repo
        .createQueryBuilder('r')
        .where('r.id = :requestId', { requestId })
        .setLock('pessimistic_write')
        .getOne();
      if (!request)
        throw new NotFoundException({
          code: 'SELLER_REQUEST_NOT_FOUND',
          message: 'Seller upgrade request was not found.',
        });
      if (request.userId === reviewerId)
        throw new ForbiddenException({
          code: 'SELLER_REQUEST_SELF_REVIEW_FORBIDDEN',
          message: 'You cannot review your own seller upgrade request.',
        });
      if (request.status !== 'PENDING')
        throw new ConflictException({
          code: 'SELLER_REQUEST_NOT_PENDING',
          message: 'Only a pending seller request can be approved.',
        });
      const user = await manager
        .getRepository(UserEntity)
        .findOne({ where: { id: request.userId } });
      if (!user || user.status !== 'ACTIVE' || user.deletedAt) {
        throw new ConflictException({
          code: 'APPLICANT_ACCOUNT_NOT_ACTIVE',
          message:
            'Cannot approve a seller request for an inactive or deleted account.',
        });
      }
      const sellerRole = await manager
        .getRepository(RoleEntity)
        .findOne({ where: { code: 'SELLER', isDeleted: false } });
      const buyerRole = await manager
        .getRepository(RoleEntity)
        .findOne({ where: { code: 'BUYER', isDeleted: false } });
      if (!sellerRole)
        throw new ConflictException({
          code: 'SELLER_ROLE_NOT_CONFIGURED',
          message:
            'SELLER role is not configured. Run the Identity seed before reviewing applications.',
        });
      if (!buyerRole)
        throw new ConflictException({
          code: 'BUYER_ROLE_NOT_CONFIGURED',
          message:
            'BUYER role is not configured. Run the Identity seed before reviewing applications.',
        });
      const userRoleRepo = manager.getRepository(UserRoleEntity);
      await userRoleRepo
        .createQueryBuilder()
        .insert()
        .values([
          {
            userId: request.userId,
            roleId: buyerRole.id,
            assignedBy: reviewerId,
          },
          {
            userId: request.userId,
            roleId: sellerRole.id,
            assignedBy: reviewerId,
          },
        ])
        .orIgnore()
        .execute();
      await repo
        .createQueryBuilder()
        .update(SellerUpgradeRequestEntity)
        .set({
          status: 'APPROVED',
          reviewedBy: reviewerId,
          reviewedAt: () => 'NOW()',
          decisionReason: null,
          updatedAt: () => 'NOW()',
        })
        .where('id = :requestId', { requestId })
        .execute();
      await writeAudit(
        manager,
        reviewerId,
        'SellerUpgradeApproved',
        'SELLER_UPGRADE_REQUEST',
        requestId,
        { applicantUserId: request.userId, roleGranted: 'SELLER' },
        ip,
      );
      await writeOutbox(
        manager,
        'SellerUpgradeApproved',
        'SELLER_UPGRADE_REQUEST',
        requestId,
        {
          requestId,
          userId: request.userId,
          role: 'SELLER',
          reviewedBy: reviewerId,
        },
      );
      const updated = await repo.findOneByOrFail({ id: requestId });
      return {
        ...this.mapOwn(updated),
        status: 'APPROVED' as const,
        decisionReason: null,
        reviewedBy: reviewerId,
        applicant: { id: request.userId },
        roleGranted: 'SELLER' as const,
        applicantUserId: request.userId,
      };
    });
    await this.realtime.publishToRoles(
      'identity.seller-upgrade.approved',
      ['ADMIN', 'SUPPORT_STAFF'],
      {
        requestId,
        applicantUserId: result.applicantUserId,
        status: 'APPROVED',
        roleGranted: 'SELLER',
      },
      [result.applicantUserId],
    );
    await this.realtime.publishToUser(
      'identity.authorization.changed',
      result.applicantUserId,
      {
        reason: 'SELLER_UPGRADE_APPROVED',
        roles: ['BUYER', 'SELLER'],
      },
    );
    const { applicantUserId: _applicantUserId, ...response } = result;
    return response;
  }

  async reject(
    requestId: string,
    reviewerId: string,
    reason: string,
    ip?: string,
  ) {
    const result = await this.db.transaction(async (manager) => {
      const repo = manager.getRepository(SellerUpgradeRequestEntity);
      const request = await repo
        .createQueryBuilder('r')
        .where('r.id = :requestId', { requestId })
        .setLock('pessimistic_write')
        .getOne();
      if (!request)
        throw new NotFoundException({
          code: 'SELLER_REQUEST_NOT_FOUND',
          message: 'Seller upgrade request was not found.',
        });
      if (request.userId === reviewerId)
        throw new ForbiddenException({
          code: 'SELLER_REQUEST_SELF_REVIEW_FORBIDDEN',
          message: 'You cannot review your own seller upgrade request.',
        });
      if (request.status !== 'PENDING')
        throw new ConflictException({
          code: 'SELLER_REQUEST_NOT_PENDING',
          message: 'Only a pending seller request can be rejected.',
        });
      await repo
        .createQueryBuilder()
        .update(SellerUpgradeRequestEntity)
        .set({
          status: 'REJECTED',
          reviewedBy: reviewerId,
          reviewedAt: () => 'NOW()',
          decisionReason: reason.trim(),
          updatedAt: () => 'NOW()',
        })
        .where('id = :requestId', { requestId })
        .execute();
      await writeAudit(
        manager,
        reviewerId,
        'SellerUpgradeRejected',
        'SELLER_UPGRADE_REQUEST',
        requestId,
        { applicantUserId: request.userId, reason: reason.trim() },
        ip,
      );
      await writeOutbox(
        manager,
        'SellerUpgradeRejected',
        'SELLER_UPGRADE_REQUEST',
        requestId,
        {
          requestId,
          userId: request.userId,
          reason: reason.trim(),
          reviewedBy: reviewerId,
        },
      );
      const updated = await repo.findOneByOrFail({ id: requestId });
      return {
        ...this.mapOwn(updated),
        status: 'REJECTED' as const,
        decisionReason: reason.trim(),
        reviewedBy: reviewerId,
        applicant: { id: request.userId },
        applicantUserId: request.userId,
      };
    });
    await this.realtime.publishToRoles(
      'identity.seller-upgrade.rejected',
      ['ADMIN', 'SUPPORT_STAFF'],
      {
        requestId,
        applicantUserId: result.applicantUserId,
        status: 'REJECTED',
        reason: result.decisionReason,
      },
      [result.applicantUserId],
    );
    const { applicantUserId: _applicantUserId, ...response } = result;
    return response;
  }
}
