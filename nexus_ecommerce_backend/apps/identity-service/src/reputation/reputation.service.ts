import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import {
  ReputationAdjustmentEntity,
  ReputationDisputeEntity,
  ReputationPenaltyEntity,
  ReputationTransactionEntity,
  SystemConfigEntity,
  UserEntity,
  UserRatingEntity,
  UserReputationHistoryEntity,
  UserReputationSummaryEntity,
} from '../database/entities/identity.entities.js';
import {
  isUniqueViolation,
  writeAudit,
  writeOutbox,
} from '../common/audit.util.js';
import { IdentityRealtimePublisher } from '../common/identity-realtime.publisher.js';
import {
  CreateRatingDto,
  ApplyPenaltyDto,
  AdjustReputationDto,
  AssociateDisputeDto,
  ResolveRatingDisputeDto,
} from './reputation.dto.js';

@Injectable()
export class ReputationService {
  constructor(
    private readonly db: DataSource,
    private readonly realtime: IdentityRealtimePublisher,
  ) {}

  private async configMap(
    keys: string[],
    manager: EntityManager = this.db.manager,
  ): Promise<Record<string, unknown>> {
    const configs = await manager
      .getRepository(SystemConfigEntity)
      .find({ where: { configKey: In(keys) } });
    return Object.fromEntries(
      configs.map((row) => [row.configKey, row.configValue]),
    );
  }

  private async recalculate(
    userId: string,
    manager: EntityManager,
    historyContext: {
      sourceType: string;
      sourceId?: string | null;
      publicReason?: string | null;
    } = { sourceType: 'SUMMARY_CHANGE' },
  ): Promise<{ score: number; trustLevel: string }> {
    // The schema trigger reads these transaction-local settings to append a reputation-history snapshot.
    await manager
      .createQueryBuilder()
      .select(
        "set_config('app.reputation_source_type', :sourceType, TRUE)",
        'source_type',
      )
      .addSelect(
        "set_config('app.reputation_source_id', :sourceId, TRUE)",
        'source_id',
      )
      .addSelect(
        "set_config('app.reputation_public_reason', :publicReason, TRUE)",
        'public_reason',
      )
      // TypeORM requires a main alias for SELECT queries. Use one seeded config row as the
      // single-row source so the transaction-local settings are applied exactly once.
      .from(SystemConfigEntity, 'config')
      .limit(1)
      .setParameters({
        sourceType: historyContext.sourceType,
        sourceId: historyContext.sourceId || '',
        publicReason: historyContext.publicReason || '',
      })
      .getRawOne();

    const t = await manager
      .getRepository(ReputationTransactionEntity)
      .createQueryBuilder('t')
      .select('CAST(COUNT(*) AS int)', 'total')
      .addSelect(
        "CAST(COUNT(*) FILTER (WHERE t.outcome IN ('COMPLETED','SETTLED','SUCCESS')) AS int)",
        'succeeded',
      )
      .addSelect(
        "CAST(COUNT(*) FILTER (WHERE t.outcome IN ('FAILED','CANCELLED','PAYMENT_TIMEOUT')) AS int)",
        'failed',
      )
      .addSelect(
        "CAST(COUNT(*) FILTER (WHERE t.transactionType = 'AUCTION' AND t.outcome IN ('SETTLED','SUCCESS')) AS int)",
        'successful_auctions',
      )
      .addSelect(
        "CAST(COUNT(*) FILTER (WHERE t.transactionType = 'AUCTION' AND t.outcome IN ('FAILED','PAYMENT_TIMEOUT')) AS int)",
        'failed_auctions',
      )
      .where('(t.buyerUserId = :userId OR t.sellerUserId = :userId)', {
        userId,
      })
      .getRawOne<{
        total: string;
        succeeded: string;
        failed: string;
        successful_auctions: string;
        failed_auctions: string;
      }>();
    const ratingRow = await manager
      .getRepository(UserRatingEntity)
      .createQueryBuilder('r')
      .select('CAST(AVG(r.score) AS numeric)', 'average')
      .where('r.ratedUserId = :userId', { userId })
      .andWhere("r.status = 'ACTIVE'")
      .getRawOne<{ average: string | null }>();
    const penaltyRow = await manager
      .getRepository(ReputationPenaltyEntity)
      .createQueryBuilder('p')
      .select('CAST(COALESCE(SUM(p.scoreDelta), 0) AS numeric)', 'total')
      .where('p.userId = :userId', { userId })
      .andWhere("p.status = 'ACTIVE'")
      .getRawOne<{ total: string }>();
    const adjustmentRow = await manager
      .getRepository(ReputationAdjustmentEntity)
      .createQueryBuilder('a')
      .select('CAST(COALESCE(SUM(a.delta), 0) AS numeric)', 'total')
      .where('a.userId = :userId', { userId })
      .getRawOne<{ total: string }>();
    const average =
      ratingRow?.average == null ? null : Number(ratingRow.average);
    const successful = Number(t?.succeeded || 0);
    const total = Number(t?.total || 0);
    const ratingComponent = average === null ? 0 : (average - 3) * 10;
    const successRatioComponent = total ? (successful / total - 0.5) * 20 : 0;
    const score = Math.max(
      0,
      Math.min(
        100,
        Math.round(
          (50 +
            ratingComponent +
            successRatioComponent +
            Number(penaltyRow?.total || 0) +
            Number(adjustmentRow?.total || 0)) *
            100,
        ) / 100,
      ),
    );
    const previous = await manager
      .getRepository(UserReputationSummaryEntity)
      .findOne({ where: { userId } });
    const previousTrustLevel = previous?.trustLevel;
    const config = await manager
      .getRepository(SystemConfigEntity)
      .findOne({ where: { configKey: 'TRUST_LEVEL_THRESHOLDS' } });
    const configuredThresholds = config?.configValue;
    const thresholdValue =
      configuredThresholds &&
      typeof configuredThresholds === 'object' &&
      !Array.isArray(configuredThresholds)
        ? (configuredThresholds as Record<string, number>)
        : { NEW: 0, STANDARD: 40, TRUSTED: 70, EXCELLENT: 90 };
    const eligibleLevels = Object.entries(thresholdValue)
      .filter(([, threshold]) => score >= Number(threshold))
      .sort((a, b) => Number(a[1]) - Number(b[1]));
    const level = eligibleLevels.length
      ? eligibleLevels[eligibleLevels.length - 1][0]
      : 'NEW';
    await manager.getRepository(UserReputationSummaryEntity).upsert(
      {
        userId,
        score: String(score),
        trustLevel: level,
        totalTransactions: total,
        successfulTransactions: successful,
        failedTransactions: Number(t?.failed || 0),
        successfulAuctions: Number(t?.successful_auctions || 0),
        failedAuctions: Number(t?.failed_auctions || 0),
        updatedAt: new Date(),
      },
      ['userId'],
    );
    if (previousTrustLevel && previousTrustLevel !== level) {
      await writeOutbox(manager, 'TrustLevelChanged', 'USER', userId, {
        userId,
        previousTrustLevel,
        trustLevel: level,
        score,
      });
    }
    return { score, trustLevel: level };
  }

  async publicSummary(userId: string) {
    const row = await this.db
      .getRepository(UserEntity)
      .createQueryBuilder('u')
      .leftJoin(UserReputationSummaryEntity, 's', 's.userId = u.id')
      .select('u.id', 'id')
      .addSelect('u.fullName', 'full_name')
      .addSelect('s.score', 'score')
      .addSelect('s.trustLevel', 'trust_level')
      .addSelect('s.totalTransactions', 'total_transactions')
      .addSelect('s.successfulTransactions', 'successful_transactions')
      .addSelect('s.failedTransactions', 'failed_transactions')
      .addSelect('s.successfulAuctions', 'successful_auctions')
      .addSelect('s.failedAuctions', 'failed_auctions')
      .addSelect('s.updatedAt', 'updated_at')
      .where('u.id = :userId', { userId })
      .andWhere('u.deletedAt IS NULL')
      .andWhere("u.status <> 'DELETED'")
      .getRawOne<any>();
    if (!row)
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        message: 'User not found.',
      });
    return {
      userId: row.id,
      fullName: row.full_name,
      score: Number(row.score ?? 50),
      trustLevel: row.trust_level ?? 'STANDARD',
      transactionSummary: {
        total: row.total_transactions ?? 0,
        successful: row.successful_transactions ?? 0,
        failed: row.failed_transactions ?? 0,
        successfulAuctions: row.successful_auctions ?? 0,
        failedAuctions: row.failed_auctions ?? 0,
      },
      updatedAt: row.updated_at ?? null,
    };
  }

  async publicBadges(userId: string) {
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
        message: 'User not found.',
      });
    return {
      userId,
      configured: false,
      items: [] as Array<{ code: string; name: string; description: string }>,
      total: 0,
      empty: true,
      message: 'Reputation badge rules have not been configured.',
    };
  }

  async publicHistory(userId: string, pageInput: number, limitInput: number) {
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
        message: 'User not found.',
      });
    const page = Math.max(1, Number(pageInput) || 1);
    const limit = Math.min(100, Math.max(1, Number(limitInput) || 20));
    const historyRepo = this.db.getRepository(UserReputationHistoryEntity);
    const base = historyRepo
      .createQueryBuilder('h')
      .where('h.userId = :userId', { userId });
    const [rows, total] = await Promise.all([
      base
        .clone()
        .select('h.scoreBefore', 'score_before')
        .addSelect('h.scoreAfter', 'score_after')
        .addSelect('h.scoreDelta', 'score_delta')
        .addSelect('h.trustLevelBefore', 'trust_level_before')
        .addSelect('h.trustLevelAfter', 'trust_level_after')
        .addSelect('h.sourceType', 'source_type')
        .addSelect('h.publicReason', 'public_reason')
        .addSelect('h.occurredAt', 'occurred_at')
        .orderBy('h.occurredAt', 'DESC')
        .addOrderBy('h.id', 'DESC')
        .take(limit)
        .skip((page - 1) * limit)
        .getRawMany<any>(),
      base.clone().getCount(),
    ]);
    const items = rows.map((row) => ({
      scoreBefore: row.score_before === null ? null : Number(row.score_before),
      scoreAfter: Number(row.score_after),
      delta: Number(row.score_delta),
      trustLevelBefore: row.trust_level_before,
      trustLevelAfter: row.trust_level_after,
      sourceType: row.source_type,
      reason: row.public_reason,
      occurredAt: row.occurred_at,
    }));
    return {
      items,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      empty: items.length === 0,
    };
  }

  async reputationPrivileges(userId: string) {
    const summary = await this.publicSummary(userId);
    const [bid, createAuction, configMap] = await Promise.all([
      this.actionEligibility(userId, 'AUCTION.BID'),
      this.actionEligibility(userId, 'AUCTION.CREATE'),
      this.configMap([
        'FEATURE_REPUTATION_ENFORCEMENT',
        'MIN_REPUTATION_TO_BID',
        'MIN_REPUTATION_TO_SELL',
      ]),
    ]);
    const rawEnforcement = configMap.FEATURE_REPUTATION_ENFORCEMENT;
    const enforcementEnabled =
      rawEnforcement === undefined
        ? true
        : rawEnforcement === true || rawEnforcement === 'true';
    const minReputationToBid = Number(configMap.MIN_REPUTATION_TO_BID ?? 40);
    const minReputationToSell = Number(configMap.MIN_REPUTATION_TO_SELL ?? 50);
    const safeAction = (result: any) => ({
      eligible: result.eligible,
      reason: result.reason ?? null,
      minimumRequiredScore: result.minimumRequiredScore ?? null,
      restrictions: result.restrictions ?? [],
    });
    return {
      userId,
      score: summary.score,
      trustLevel: summary.trustLevel,
      enforcementEnabled,
      policyThresholds: { minReputationToBid, minReputationToSell },
      eligibleActions: {
        'AUCTION.BID': safeAction(bid),
        'AUCTION.CREATE': safeAction(createAuction),
      },
      transactionLimits: null,
      transactionLimitsConfigured: false,
    };
  }

  async publicRatings(userId: string, pageInput: number, limitInput: number) {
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
        message: 'User not found.',
      });
    const page = Math.max(1, pageInput || 1);
    const limit = Math.min(100, Math.max(1, limitInput || 20));
    const repo = this.db.getRepository(UserRatingEntity);
    const rows = await repo
      .createQueryBuilder('r')
      .innerJoin(UserEntity, 'u', 'u.id = r.raterUserId')
      .select('r.id', 'id')
      .addSelect('r.transactionType', 'transaction_type')
      .addSelect('r.score', 'score')
      .addSelect('r.comment', 'comment')
      .addSelect('r.submittedAt', 'submitted_at')
      .addSelect('u.fullName', 'rater_name')
      .where('r.ratedUserId = :userId', { userId })
      .andWhere("r.status = 'ACTIVE'")
      .orderBy('r.submittedAt', 'DESC')
      .take(limit)
      .skip((page - 1) * limit)
      .getRawMany();
    const counts = await repo
      .createQueryBuilder('r')
      .select('CAST(COUNT(*) AS int)', 'total')
      .addSelect('CAST(AVG(r.score) AS numeric)', 'average')
      .where('r.ratedUserId = :userId', { userId })
      .andWhere("r.status = 'ACTIVE'")
      .getRawOne<{ total: string; average: string | null }>();
    return {
      items: rows,
      pagination: { page, limit, total: Number(counts?.total || 0) },
      averageScore: counts?.average == null ? null : Number(counts.average),
      empty: rows.length === 0,
    };
  }

  async rate(
    transactionTypeInput: string,
    transactionId: string,
    raterId: string,
    dto: CreateRatingDto,
    ip?: string,
  ) {
    const transactionType = transactionTypeInput.toUpperCase();
    if (!['ORDER', 'AUCTION'].includes(transactionType))
      throw new BadRequestException({
        code: 'TRANSACTION_TYPE_INVALID',
        message: 'transactionType must be ORDER or AUCTION.',
      });
    try {
      const result = await this.db.transaction(async (manager) => {
        const tx = await manager
          .getRepository(ReputationTransactionEntity)
          .createQueryBuilder('t')
          .where(
            't.transactionType = :transactionType AND t.transactionId = :transactionId',
            { transactionType, transactionId },
          )
          .setLock('pessimistic_read')
          .getOne();
        if (!tx || !['COMPLETED', 'SETTLED', 'SUCCESS'].includes(tx.outcome))
          throw new ConflictException({
            code: 'TRANSACTION_NOT_ELIGIBLE_FOR_RATING',
            message:
              'Only a completed order or successfully settled auction can be rated.',
          });
        let ratedId: string;
        if (tx.buyerUserId === raterId) ratedId = tx.sellerUserId;
        else if (tx.sellerUserId === raterId) ratedId = tx.buyerUserId;
        else
          throw new BadRequestException({
            code: 'NOT_A_TRANSACTION_PARTICIPANT',
            message:
              'Only the buyer or seller in this transaction can submit a rating.',
          });
        if (ratedId === raterId)
          throw new BadRequestException({
            code: 'SELF_RATING_NOT_ALLOWED',
            message: 'Users cannot rate themselves.',
          });
        const insert = await manager
          .getRepository(UserRatingEntity)
          .createQueryBuilder()
          .insert()
          .values({
            transactionType,
            transactionId,
            raterUserId: raterId,
            ratedUserId: ratedId,
            score: dto.score,
            comment: dto.comment?.trim() || null,
          })
          .returning('*')
          .execute();
        const rating = insert.raw[0];
        const summary = await this.recalculate(ratedId, manager, {
          sourceType: 'RATING_RECEIVED',
          sourceId: rating.id,
          publicReason: 'Rating received',
        });
        await writeAudit(
          manager,
          raterId,
          'UserRated',
          'USER_RATING',
          rating.id,
          {
            ratedUserId: ratedId,
            score: dto.score,
            transactionType,
            transactionId,
          },
          ip,
        );
        await writeOutbox(manager, 'UserRated', 'USER_RATING', rating.id, {
          ratingId: rating.id,
          raterId,
          ratedUserId: ratedId,
          score: dto.score,
          summary,
        });
        await writeOutbox(manager, 'ReputationScoreUpdated', 'USER', ratedId, {
          userId: ratedId,
          ...summary,
        });
        return { rating, reputation: summary, ratedUserId: ratedId };
      });
      await this.realtime.publishToUser(
        'identity.reputation.updated',
        result.ratedUserId,
        {
          reason: 'RATING_RECEIVED',
          reputation: result.reputation,
        },
      );
      const { ratedUserId: _ratedUserId, ...response } = result;
      return response;
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException({
          code: 'TRANSACTION_ALREADY_RATED',
          message: 'Each party may submit at most one rating per transaction.',
        });
      }
      throw error;
    }
  }

  async recalculateForTransaction(
    userId: string,
    manager: EntityManager,
    orderId: string,
  ) {
    return this.recalculate(userId, manager, {
      sourceType: 'ORDER_COMPLETED',
      sourceId: orderId,
      publicReason: 'ORDER_COMPLETED',
    });
  }

  async getOrderRatingProjection(orderId: string, buyerId: string) {
    const rows = (await this.db.query(
      `SELECT r.score, r.comment, r.submitted_at AS "submittedAt"
         FROM reputation_transactions t
         LEFT JOIN user_ratings r
           ON r.transaction_type = t.transaction_type
          AND r.transaction_id = t.transaction_id
          AND r.rater_user_id = t.buyer_user_id
          AND r.status = 'ACTIVE'
        WHERE t.transaction_type = 'ORDER'
          AND t.transaction_id = $1
          AND t.buyer_user_id = $2
          AND t.outcome IN ('COMPLETED', 'SETTLED', 'SUCCESS')
        LIMIT 1`,
      [orderId, buyerId],
    )) as Array<{
      score: number | null;
      comment: string | null;
      submittedAt: string | Date | null;
    }>;
    const row = rows[0];
    return row
      ? {
          hasRated: row.score !== null,
          score: row.score,
          comment: row.comment,
          submittedAt: row.submittedAt
            ? new Date(row.submittedAt).toISOString()
            : null,
        }
      : null;
  }

  async actionEligibility(userId: string, actionInput: string) {
    const action = (actionInput || '').trim().toUpperCase();
    if (!action)
      throw new BadRequestException({
        code: 'ACTION_REQUIRED',
        message: 'Query parameter action is required.',
      });
    const user = await this.db
      .getRepository(UserEntity)
      .createQueryBuilder('u')
      .select('u.id', 'id')
      .addSelect('u.status', 'status')
      .where('u.id = :userId', { userId })
      .andWhere('u.deletedAt IS NULL')
      .andWhere("u.status <> 'DELETED'")
      .getRawOne<{ id: string; status: string }>();
    if (!user)
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        message: 'User not found.',
      });
    const configMap = await this.configMap([
      'FEATURE_REPUTATION_ENFORCEMENT',
      'MIN_REPUTATION_TO_BID',
      'MIN_REPUTATION_TO_SELL',
    ]);
    const enforcementEnabled = configMap.FEATURE_REPUTATION_ENFORCEMENT ?? true;
    const summary = await this.db
      .getRepository(UserReputationSummaryEntity)
      .findOne({ where: { userId } });
    const score = Number(summary?.score ?? 50);
    const trustLevel = summary?.trustLevel ?? 'STANDARD';
    if (!enforcementEnabled)
      return {
        userId,
        action,
        eligible: user.status === 'ACTIVE',
        score,
        trustLevel,
        enforcementEnabled: false,
        reason: user.status === 'ACTIVE' ? null : 'ACCOUNT_NOT_ACTIVE',
      };
    const penalties = await this.db
      .getRepository(ReputationPenaltyEntity)
      .createQueryBuilder('p')
      .select('p.id', 'id')
      .addSelect('p.penaltyType', 'penalty_type')
      .addSelect('p.reason', 'reason')
      .addSelect('p.restrictedActions', 'restricted_actions')
      .addSelect('p.restrictionUntil', 'restriction_until')
      .where('p.userId = :userId', { userId })
      .andWhere("p.status = 'ACTIVE'")
      .andWhere('(p.restrictionUntil IS NULL OR p.restrictionUntil > NOW())')
      .andWhere(
        '(p.restrictedActions @> CAST(:actionJson AS jsonb) OR p.restrictedActions @> CAST(:allActions AS jsonb))',
        {
          actionJson: JSON.stringify([action]),
          allActions: JSON.stringify(['ALL']),
        },
      )
      .orderBy('p.createdAt', 'DESC')
      .getRawMany<any>();
    if (user.status !== 'ACTIVE')
      return {
        userId,
        action,
        eligible: false,
        score,
        trustLevel,
        enforcementEnabled: true,
        reason: 'ACCOUNT_NOT_ACTIVE',
      };
    if (penalties.length)
      return {
        userId,
        action,
        eligible: false,
        score,
        trustLevel,
        enforcementEnabled: true,
        reason: 'ACTIVE_REPUTATION_PENALTY',
        restrictions: penalties.map((p) => ({
          id: p.id,
          penaltyType: p.penalty_type,
          restrictionUntil: p.restriction_until,
        })),
      };
    let minimum: number | null = null;
    if (action === 'AUCTION.BID')
      minimum = Number(configMap.MIN_REPUTATION_TO_BID ?? 40);
    if (action === 'AUCTION.CREATE' || action === 'AUCTION.CREATE_AUCTION')
      minimum = Number(configMap.MIN_REPUTATION_TO_SELL ?? 50);
    if (minimum !== null && score < minimum)
      return {
        userId,
        action,
        eligible: false,
        score,
        trustLevel,
        minimumRequiredScore: minimum,
        enforcementEnabled: true,
        reason: 'MINIMUM_REPUTATION_NOT_MET',
      };
    return {
      userId,
      action,
      eligible: true,
      score,
      trustLevel,
      ...(minimum === null ? {} : { minimumRequiredScore: minimum }),
      enforcementEnabled: true,
      reason: null,
    };
  }

  private ratingRaw(row: UserRatingEntity) {
    return {
      id: row.id,
      transaction_type: row.transactionType,
      transaction_id: row.transactionId,
      rater_user_id: row.raterUserId,
      rated_user_id: row.ratedUserId,
      score: row.score,
      comment: row.comment,
      status: row.status,
      dispute_id: row.disputeId,
      submitted_at: row.submittedAt,
      updated_at: row.updatedAt,
    };
  }
  private penaltyRaw(row: ReputationPenaltyEntity) {
    return {
      id: row.id,
      user_id: row.userId,
      penalty_type: row.penaltyType,
      reason: row.reason,
      score_delta: row.scoreDelta,
      restricted_actions: row.restrictedActions,
      restriction_until: row.restrictionUntil,
      status: row.status,
      created_by: row.createdBy,
      created_at: row.createdAt,
    };
  }
  private adjustmentRaw(row: ReputationAdjustmentEntity) {
    return {
      id: row.id,
      user_id: row.userId,
      adjusted_by: row.adjustedBy,
      delta: row.delta,
      reason: row.reason,
      created_at: row.createdAt,
    };
  }

  async adminDetail(userId: string) {
    const summary = await this.publicSummary(userId);
    const [ratingRows, penaltyRows, adjustmentRows] = await Promise.all([
      this.db
        .getRepository(UserRatingEntity)
        .createQueryBuilder('r')
        .where('r.ratedUserId = :userId', { userId })
        .orderBy('r.submittedAt', 'DESC')
        .take(500)
        .getMany(),
      this.db
        .getRepository(ReputationPenaltyEntity)
        .createQueryBuilder('p')
        .where('p.userId = :userId', { userId })
        .orderBy('p.createdAt', 'DESC')
        .take(500)
        .getMany(),
      this.db
        .getRepository(ReputationAdjustmentEntity)
        .createQueryBuilder('a')
        .where('a.userId = :userId', { userId })
        .orderBy('a.createdAt', 'DESC')
        .take(500)
        .getMany(),
    ]);
    return {
      summary,
      ratings: ratingRows.map((row) => this.ratingRaw(row)),
      penalties: penaltyRows.map((row) => this.penaltyRaw(row)),
      adjustments: adjustmentRows.map((row) => this.adjustmentRaw(row)),
    };
  }

  async penalties(userId: string) {
    const user = await this.db
      .getRepository(UserEntity)
      .findOne({ where: { id: userId }, select: { id: true } });
    if (!user)
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        message: 'User not found.',
      });
    const rows = await this.db
      .getRepository(ReputationPenaltyEntity)
      .createQueryBuilder('p')
      .where('p.userId = :userId', { userId })
      .orderBy('p.createdAt', 'DESC')
      .getMany();
    const items = rows.map((row) => this.penaltyRaw(row));
    return { items, empty: items.length === 0 };
  }

  async applyPenalty(
    userId: string,
    dto: ApplyPenaltyDto,
    actorId: string,
    ip?: string,
  ) {
    const user = await this.db
      .getRepository(UserEntity)
      .createQueryBuilder('u')
      .select(['u.id'])
      .where('u.id = :userId', { userId })
      .andWhere('u.deletedAt IS NULL')
      .getOne();
    if (!user)
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        message: 'User not found.',
      });
    const result = await this.db.transaction(async (manager) => {
      const repo = manager.getRepository(ReputationPenaltyEntity);
      const penalty = await repo.save(
        repo.create({
          userId,
          penaltyType: dto.penaltyType,
          reason: dto.reason,
          scoreDelta: String(dto.scoreDelta),
          restrictedActions: dto.restrictedActions || [],
          restrictionUntil: dto.restrictionUntil
            ? new Date(dto.restrictionUntil)
            : null,
          status: 'ACTIVE',
          createdBy: actorId,
        }),
      );
      const summary = await this.recalculate(userId, manager, {
        sourceType: 'PENALTY_APPLIED',
        sourceId: penalty.id,
        publicReason: 'Reputation policy applied',
      });
      await writeAudit(
        manager,
        actorId,
        'ReputationPenaltyApplied',
        'REPUTATION_PENALTY',
        penalty.id,
        { userId, penaltyType: dto.penaltyType, scoreDelta: dto.scoreDelta },
        ip,
      );
      await writeOutbox(
        manager,
        'ReputationPenaltyApplied',
        'REPUTATION_PENALTY',
        penalty.id,
        {
          penaltyId: penalty.id,
          userId,
          scoreDelta: dto.scoreDelta,
          restrictedActions: dto.restrictedActions,
        },
      );
      await writeOutbox(manager, 'ReputationScoreUpdated', 'USER', userId, {
        userId,
        ...summary,
      });
      return { penalty: this.penaltyRaw(penalty), reputation: summary };
    });
    await this.realtime.publishToUser('identity.reputation.updated', userId, {
      reason: 'PENALTY_APPLIED',
      reputation: result.reputation,
    });
    return result;
  }

  async applyAuctionPaymentTimeout(
    userId: string,
    settlementId: string,
    penaltyScore: number,
  ) {
    const result = await this.db.transaction(async (manager) => {
      const existing = (await manager.query(
        `SELECT penalty_id FROM auction_payment_timeout_penalties
         WHERE settlement_id=$1`,
        [settlementId],
      )) as Array<{ penalty_id: string }>;
      if (existing[0]) {
        return { penaltyId: existing[0].penalty_id, duplicate: true };
      }
      const user = await manager
        .getRepository(UserEntity)
        .createQueryBuilder('u')
        .select(['u.id'])
        .where('u.id=:userId', { userId })
        .andWhere('u.deletedAt IS NULL')
        .getOne();
      if (!user) return { penaltyId: null, duplicate: false };

      const repo = manager.getRepository(ReputationPenaltyEntity);
      const penalty = await repo.save(
        repo.create({
          userId,
          penaltyType: 'AUCTION_PAYMENT_TIMEOUT',
          reason: 'Auction winner did not pay before the payment deadline.',
          scoreDelta: String(-Math.abs(penaltyScore)),
          restrictedActions: [],
          restrictionUntil: null,
          status: 'ACTIVE',
          createdBy: '00000000-0000-0000-0000-000000000001',
        }),
      );
      await manager.query(
        `INSERT INTO auction_payment_timeout_penalties (settlement_id, penalty_id)
         VALUES ($1,$2)`,
        [settlementId, penalty.id],
      );
      const reputation = await this.recalculate(userId, manager, {
        sourceType: 'PENALTY_APPLIED',
        sourceId: penalty.id,
        publicReason: 'Auction payment deadline missed',
      });
      await writeOutbox(
        manager,
        'ReputationPenaltyApplied',
        'REPUTATION_PENALTY',
        penalty.id,
        {
          penaltyId: penalty.id,
          userId,
          scoreDelta: -Math.abs(penaltyScore),
          restrictedActions: [],
        },
      );
      await writeOutbox(manager, 'ReputationScoreUpdated', 'USER', userId, {
        userId,
        ...reputation,
      });
      return { penaltyId: penalty.id, duplicate: false, reputation };
    });
    if (result.reputation) {
      await this.realtime.publishToUser('identity.reputation.updated', userId, {
        reason: 'AUCTION_PAYMENT_TIMEOUT',
        reputation: result.reputation,
      });
    }
    return result;
  }

  async adjust(
    userId: string,
    dto: AdjustReputationDto,
    actorId: string,
    ip?: string,
  ) {
    const user = await this.db
      .getRepository(UserEntity)
      .createQueryBuilder('u')
      .select(['u.id'])
      .where('u.id = :userId', { userId })
      .andWhere('u.deletedAt IS NULL')
      .getOne();
    if (!user)
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        message: 'User not found.',
      });
    const result = await this.db.transaction(async (manager) => {
      const repo = manager.getRepository(ReputationAdjustmentEntity);
      const adjustment = await repo.save(
        repo.create({
          userId,
          adjustedBy: actorId,
          delta: String(dto.delta),
          reason: dto.reason,
        }),
      );
      const summary = await this.recalculate(userId, manager, {
        sourceType: 'ADMIN_ADJUSTMENT',
        sourceId: adjustment.id,
        publicReason: 'Reputation adjusted',
      });
      await writeAudit(
        manager,
        actorId,
        'ReputationScoreAdjusted',
        'USER_REPUTATION',
        userId,
        { delta: dto.delta, reason: dto.reason },
        ip,
      );
      await writeOutbox(manager, 'ReputationScoreUpdated', 'USER', userId, {
        userId,
        ...summary,
      });
      return {
        adjustment: this.adjustmentRaw(adjustment),
        reputation: summary,
      };
    });
    await this.realtime.publishToUser('identity.reputation.updated', userId, {
      reason: 'ADMIN_ADJUSTMENT',
      reputation: result.reputation,
    });
    return result;
  }

  async associateDispute(
    ratingId: string,
    dto: AssociateDisputeDto,
    actorId: string,
    ip?: string,
  ) {
    const result = await this.db.transaction(async (manager) => {
      const rating = await manager
        .getRepository(UserRatingEntity)
        .createQueryBuilder('r')
        .where('r.id = :ratingId', { ratingId })
        .setLock('pessimistic_write')
        .getOne();
      if (!rating)
        throw new NotFoundException({
          code: 'RATING_NOT_FOUND',
          message: 'Rating not found.',
        });
      const disputeRepo = manager.getRepository(ReputationDisputeEntity);
      const dispute = await disputeRepo.save(
        disputeRepo.create({
          externalDisputeId: dto.externalDisputeId,
          ratingId,
        }),
      );
      await manager
        .getRepository(UserRatingEntity)
        .createQueryBuilder()
        .update(UserRatingEntity)
        .set({
          status: 'FLAGGED',
          disputeId: dto.externalDisputeId,
          updatedAt: () => 'NOW()',
        })
        .where('id = :ratingId', { ratingId })
        .execute();
      await this.recalculate(rating.ratedUserId, manager, {
        sourceType: 'RATING_DISPUTED',
        sourceId: ratingId,
        publicReason: 'Rating dispute opened',
      });
      await writeOutbox(
        manager,
        'ReputationScoreUpdated',
        'USER',
        rating.ratedUserId,
        {
          userId: rating.ratedUserId,
          ...(await this.currentSummary(rating.ratedUserId, manager)),
        },
      );
      await writeAudit(
        manager,
        actorId,
        'RatingFlaggedForDispute',
        'USER_RATING',
        ratingId,
        { disputeId: dto.externalDisputeId },
        ip,
      );
      return {
        response: {
          id: dispute.id,
          external_dispute_id: dispute.externalDisputeId,
          rating_id: dispute.ratingId,
          outcome: dispute.outcome,
          resolution_note: dispute.resolutionNote,
          resolved_by: dispute.resolvedBy,
          resolved_at: dispute.resolvedAt,
          created_at: dispute.createdAt,
        },
        ratedUserId: rating.ratedUserId,
      };
    });
    await this.realtime.publishToUser(
      'identity.reputation.updated',
      result.ratedUserId,
      { reason: 'RATING_DISPUTED' },
    );
    return result.response;
  }

  private async currentSummary(userId: string, manager: EntityManager) {
    const row = await manager
      .getRepository(UserReputationSummaryEntity)
      .findOne({ where: { userId } });
    return {
      score: Number(row?.score ?? 50),
      trustLevel: row?.trustLevel ?? 'STANDARD',
    };
  }

  async resolveDispute(
    disputeId: string,
    dto: ResolveRatingDisputeDto,
    actorId: string,
    ip?: string,
  ) {
    const result = await this.db.transaction(async (manager) => {
      const dispute = await manager
        .getRepository(ReputationDisputeEntity)
        .createQueryBuilder('d')
        .where('d.id = :disputeId', { disputeId })
        .setLock('pessimistic_write')
        .getOne();
      if (!dispute)
        throw new NotFoundException({
          code: 'REPUTATION_DISPUTE_NOT_FOUND',
          message: 'Reputation dispute not found.',
        });
      const ratingRepo = manager.getRepository(UserRatingEntity);
      const rating = await ratingRepo
        .createQueryBuilder('r')
        .where('r.id = :ratingId', { ratingId: dispute.ratingId })
        .setLock('pessimistic_write')
        .getOne();
      if (!rating)
        throw new NotFoundException({
          code: 'RATING_NOT_FOUND',
          message: 'Rating not found.',
        });
      if (dispute.resolvedAt)
        throw new ConflictException({
          code: 'DISPUTE_ALREADY_RESOLVED',
          message: 'This dispute has already been resolved.',
        });
      let status = 'ACTIVE';
      if (dto.outcome === 'REMOVED') status = 'REMOVED';
      if (dto.outcome === 'ADJUSTED' && !dto.adjustedScore)
        throw new BadRequestException({
          code: 'ADJUSTED_SCORE_REQUIRED',
          message: 'adjustedScore is required for ADJUSTED outcome.',
        });
      if (dto.outcome === 'ADJUSTED') {
        await ratingRepo
          .createQueryBuilder()
          .update(UserRatingEntity)
          .set({
            score: dto.adjustedScore!,
            status: 'ACTIVE',
            updatedAt: () => 'NOW()',
          })
          .where('id = :id', { id: rating.id })
          .execute();
      } else {
        await ratingRepo
          .createQueryBuilder()
          .update(UserRatingEntity)
          .set({ status, updatedAt: () => 'NOW()' })
          .where('id = :id', { id: rating.id })
          .execute();
      }
      await manager
        .getRepository(ReputationDisputeEntity)
        .createQueryBuilder()
        .update(ReputationDisputeEntity)
        .set({
          outcome: dto.outcome,
          resolutionNote: dto.resolutionNote,
          resolvedBy: actorId,
          resolvedAt: () => 'NOW()',
        })
        .where('id = :disputeId', { disputeId })
        .execute();
      const summary = await this.recalculate(rating.ratedUserId, manager, {
        sourceType: 'DISPUTE_RESOLVED',
        sourceId: dispute.id,
        publicReason: 'Rating dispute resolved',
      });
      await writeAudit(
        manager,
        actorId,
        'ReputationDisputeResolved',
        'REPUTATION_DISPUTE',
        disputeId,
        { ratingId: rating.id, outcome: dto.outcome },
        ip,
      );
      await writeOutbox(
        manager,
        'ReputationScoreUpdated',
        'USER',
        rating.ratedUserId,
        {
          userId: rating.ratedUserId,
          ...summary,
        },
      );
      return {
        response: {
          disputeId,
          ratingId: rating.id,
          outcome: dto.outcome,
          reputation: summary,
        },
        ratedUserId: rating.ratedUserId,
      };
    });
    await this.realtime.publishToUser(
      'identity.reputation.updated',
      result.ratedUserId,
      { reason: 'DISPUTE_RESOLVED', reputation: result.response.reputation },
    );
    return result.response;
  }
}
