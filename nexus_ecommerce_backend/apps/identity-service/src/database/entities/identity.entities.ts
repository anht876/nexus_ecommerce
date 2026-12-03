import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/** Entity mappings mirror database/identity-schema.sql. Schema DDL remains migration/script-owned. */
@Entity('users')
export class UserEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ length: 320 }) email!: string;
  @Column({ name: 'normalized_email', length: 320, unique: true })
  normalizedEmail!: string;
  @Column({ length: 32, unique: true }) phone!: string;
  @Column({ name: 'full_name', length: 200 }) fullName!: string;
  @Column({ name: 'identity_number_ciphertext', type: 'text' })
  identityNumberCiphertext!: string;
  @Column({
    name: 'identity_number_hash',
    type: 'char',
    length: 64,
    unique: true,
  })
  identityNumberHash!: string;
  @Column({ length: 20, default: 'UNSPECIFIED' }) gender!: string;
  @Column({ type: 'text' }) address!: string;
  @Column({ name: 'date_of_birth', type: 'date' }) dateOfBirth!: string;
  @Column({ name: 'password_hash', type: 'text' }) passwordHash!: string;
  @Column({ length: 20, default: 'ACTIVE' }) status!: string;
  @Column({ name: 'failed_login_attempts', type: 'integer', default: 0 })
  failedLoginAttempts!: number;
  @Column({ name: 'locked_until', type: 'timestamptz', nullable: true })
  lockedUntil!: Date | null;
  @Column({ name: 'last_login_at', type: 'timestamptz', nullable: true })
  lastLoginAt!: Date | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
  @Column({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt!: Date | null;
}

@Entity('roles')
export class RoleEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ length: 100 }) name!: string;
  @Column({ length: 64, unique: true }) code!: string;
  @Column({ type: 'text', default: '' }) description!: string;
  @Column({ name: 'is_system', default: false }) isSystem!: boolean;
  @Column({ name: 'is_deleted', default: false }) isDeleted!: boolean;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}

@Entity('privileges')
export class PrivilegeEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ length: 100, unique: true }) code!: string;
  @Column({ type: 'text' }) description!: string;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}

@Entity('user_roles')
export class UserRoleEntity {
  @PrimaryColumn({ name: 'user_id', type: 'uuid' }) userId!: string;
  @PrimaryColumn({ name: 'role_id', type: 'uuid' }) roleId!: string;
  @Column({ name: 'assigned_by', type: 'uuid', nullable: true }) assignedBy!:
    string | null;
  @CreateDateColumn({ name: 'assigned_at', type: 'timestamptz' })
  assignedAt!: Date;
}

@Entity('role_privileges')
export class RolePrivilegeEntity {
  @PrimaryColumn({ name: 'role_id', type: 'uuid' }) roleId!: string;
  @PrimaryColumn({ name: 'privilege_id', type: 'uuid' }) privilegeId!: string;
  @CreateDateColumn({ name: 'assigned_at', type: 'timestamptz' })
  assignedAt!: Date;
}

@Entity('auth_sessions')
export class AuthSessionEntity {
  @PrimaryColumn({ type: 'uuid' }) id!: string;
  @Column({ name: 'user_id', type: 'uuid' }) userId!: string;
  @Column({
    name: 'refresh_token_hash',
    type: 'char',
    length: 64,
    unique: true,
  })
  refreshTokenHash!: string;
  @Column({ name: 'token_family', type: 'uuid' }) tokenFamily!: string;
  @Column({ name: 'device_info', type: 'varchar', length: 500, nullable: true })
  deviceInfo!: string | null;
  @Column({ name: 'ip_address', type: 'inet', nullable: true }) ipAddress!:
    string | null;
  @Column({ name: 'expires_at', type: 'timestamptz' }) expiresAt!: Date;
  @Column({ name: 'active_mode', type: 'varchar', length: 10, nullable: true })
  activeMode!: string | null;
  @Column({ name: 'revoked_at', type: 'timestamptz', nullable: true })
  revokedAt!: Date | null;
  @Column({ name: 'replaced_by_session_id', type: 'uuid', nullable: true })
  replacedBySessionId!: string | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
  @Column({ name: 'last_used_at', type: 'timestamptz', nullable: true })
  lastUsedAt!: Date | null;
}

@Entity('seller_upgrade_requests')
export class SellerUpgradeRequestEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'user_id', type: 'uuid' }) userId!: string;
  @Column({ name: 'shop_name', length: 120 }) shopName!: string;
  @Column({
    name: 'shop_description',
    type: 'varchar',
    length: 2000,
    nullable: true,
  })
  shopDescription!: string | null;
  @Column({ length: 20, default: 'PENDING' }) status!: string;
  @CreateDateColumn({ name: 'submitted_at', type: 'timestamptz' })
  submittedAt!: Date;
  @Column({ name: 'reviewed_at', type: 'timestamptz', nullable: true })
  reviewedAt!: Date | null;
  @Column({ name: 'reviewed_by', type: 'uuid', nullable: true }) reviewedBy!:
    string | null;
  @Column({
    name: 'decision_reason',
    type: 'varchar',
    length: 1000,
    nullable: true,
  })
  decisionReason!: string | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}

@Entity('password_reset_tokens')
export class PasswordResetTokenEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'user_id', type: 'uuid' }) userId!: string;
  @Column({ name: 'token_hash', type: 'char', length: 64, unique: true })
  tokenHash!: string;
  @Column({ name: 'expires_at', type: 'timestamptz' }) expiresAt!: Date;
  @Column({ name: 'used_at', type: 'timestamptz', nullable: true })
  usedAt!: Date | null;
  @Column({ name: 'requested_ip', type: 'inet', nullable: true }) requestedIp!:
    string | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}

@Entity('login_attempts')
export class LoginAttemptEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'normalized_username', length: 320 })
  normalizedUsername!: string;
  @Column() succeeded!: boolean;
  @Column({ name: 'ip_address', type: 'inet', nullable: true }) ipAddress!:
    string | null;
  @CreateDateColumn({ name: 'attempted_at', type: 'timestamptz' })
  attemptedAt!: Date;
}

@Entity('audit_logs')
export class AuditLogEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'actor_user_id', type: 'uuid', nullable: true })
  actorUserId!: string | null;
  @Column({ length: 120 }) action!: string;
  @Column({ name: 'entity_type', length: 80 }) entityType!: string;
  @Column({ name: 'entity_id', type: 'varchar', length: 120, nullable: true })
  entityId!: string | null;
  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" }) details!: Record<
    string,
    unknown
  >;
  @Column({ name: 'ip_address', type: 'inet', nullable: true }) ipAddress!:
    string | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}

@Entity('outbox_events')
export class OutboxEventEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'event_id', length: 100 }) eventId!: string;
  @Column({ name: 'aggregate_type', length: 80 }) aggregateType!: string;
  @Column({ name: 'aggregate_id', length: 120 }) aggregateId!: string;
  @Column({ type: 'jsonb' }) payload!: Record<string, unknown>;
  @CreateDateColumn({ name: 'occurred_at', type: 'timestamptz' })
  occurredAt!: Date;
  @Column({ name: 'published_at', type: 'timestamptz', nullable: true })
  publishedAt!: Date | null;
  @Column({ default: 0 }) attempts!: number;
  @Column({ name: 'last_error', type: 'text', nullable: true }) lastError!:
    string | null;
}

@Entity('system_configs')
export class SystemConfigEntity {
  @PrimaryColumn({ name: 'config_key', length: 120 }) configKey!: string;
  @Column({ name: 'config_value', type: 'jsonb' }) configValue!: unknown;
  @Column({ type: 'text', default: '' }) description!: string;
  @Column({ name: 'updated_by', type: 'uuid', nullable: true }) updatedBy!:
    string | null;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}

@Entity('user_addresses')
export class UserAddressEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'user_id', type: 'uuid' }) userId!: string;
  @Column({ length: 80, default: 'Home' }) label!: string;
  @Column({ name: 'recipient_name', length: 200 }) recipientName!: string;
  @Column({ length: 32 }) phone!: string;
  @Column({ name: 'address_line1', length: 300 }) addressLine1!: string;
  @Column({
    name: 'address_line2',
    type: 'varchar',
    length: 300,
    nullable: true,
  })
  addressLine2!: string | null;
  @Column({ type: 'varchar', length: 120, nullable: true }) ward!:
    string | null;
  @Column({ type: 'varchar', length: 120, nullable: true }) district!:
    string | null;
  @Column({ length: 120 }) province!: string;
  @Column({ name: 'postal_code', type: 'varchar', length: 24, nullable: true })
  postalCode!: string | null;
  @Column({ name: 'country_code', type: 'char', length: 2, default: 'VN' })
  countryCode!: string;
  @Column({ name: 'is_default', default: false }) isDefault!: boolean;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
  @Column({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt!: Date | null;
}

@Entity('reputation_transactions')
export class ReputationTransactionEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'transaction_type', length: 20 }) transactionType!: string;
  @Column({ name: 'transaction_id', length: 120 }) transactionId!: string;
  @Column({ name: 'buyer_user_id', type: 'uuid' }) buyerUserId!: string;
  @Column({ name: 'seller_user_id', type: 'uuid' }) sellerUserId!: string;
  @Column({ length: 30 }) outcome!: string;
  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true })
  completedAt!: Date | null;
  @Column({
    name: 'source_event_id',
    type: 'varchar',
    length: 160,
    nullable: true,
  })
  sourceEventId!: string | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}

@Entity('user_reputation_summaries')
export class UserReputationSummaryEntity {
  @PrimaryColumn({ name: 'user_id', type: 'uuid' }) userId!: string;
  @Column({ type: 'numeric', precision: 5, scale: 2, default: 50 })
  score!: string;
  @Column({ name: 'trust_level', length: 30, default: 'STANDARD' })
  trustLevel!: string;
  @Column({ name: 'total_transactions', default: 0 })
  totalTransactions!: number;
  @Column({ name: 'successful_transactions', default: 0 })
  successfulTransactions!: number;
  @Column({ name: 'failed_transactions', default: 0 })
  failedTransactions!: number;
  @Column({ name: 'successful_auctions', default: 0 })
  successfulAuctions!: number;
  @Column({ name: 'failed_auctions', default: 0 }) failedAuctions!: number;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}

@Entity('user_reputation_history')
export class UserReputationHistoryEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'user_id', type: 'uuid' }) userId!: string;
  @Column({
    name: 'score_before',
    type: 'numeric',
    precision: 5,
    scale: 2,
    nullable: true,
  })
  scoreBefore!: string | null;
  @Column({ name: 'score_after', type: 'numeric', precision: 5, scale: 2 })
  scoreAfter!: string;
  @Column({
    name: 'score_delta',
    type: 'numeric',
    precision: 6,
    scale: 2,
    default: 0,
  })
  scoreDelta!: string;
  @Column({
    name: 'trust_level_before',
    type: 'varchar',
    length: 30,
    nullable: true,
  })
  trustLevelBefore!: string | null;
  @Column({ name: 'trust_level_after', length: 30 }) trustLevelAfter!: string;
  @Column({ name: 'source_type', length: 50, default: 'SUMMARY_CHANGE' })
  sourceType!: string;
  @Column({ name: 'source_id', type: 'varchar', length: 160, nullable: true })
  sourceId!: string | null;
  @Column({
    name: 'public_reason',
    type: 'varchar',
    length: 300,
    nullable: true,
  })
  publicReason!: string | null;
  @CreateDateColumn({ name: 'occurred_at', type: 'timestamptz' })
  occurredAt!: Date;
}

@Entity('user_ratings')
export class UserRatingEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'transaction_type', length: 20 }) transactionType!: string;
  @Column({ name: 'transaction_id', length: 120 }) transactionId!: string;
  @Column({ name: 'rater_user_id', type: 'uuid' }) raterUserId!: string;
  @Column({ name: 'rated_user_id', type: 'uuid' }) ratedUserId!: string;
  @Column({ type: 'smallint' }) score!: number;
  @Column({ type: 'varchar', length: 2000, nullable: true }) comment!:
    string | null;
  @Column({ length: 20, default: 'ACTIVE' }) status!: string;
  @Column({ name: 'dispute_id', type: 'varchar', length: 120, nullable: true })
  disputeId!: string | null;
  @CreateDateColumn({ name: 'submitted_at', type: 'timestamptz' })
  submittedAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}

@Entity('reputation_penalties')
export class ReputationPenaltyEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'user_id', type: 'uuid' }) userId!: string;
  @Column({ name: 'penalty_type', length: 80 }) penaltyType!: string;
  @Column({ type: 'text' }) reason!: string;
  @Column({
    name: 'score_delta',
    type: 'numeric',
    precision: 5,
    scale: 2,
    default: 0,
  })
  scoreDelta!: string;
  @Column({
    name: 'restricted_actions',
    type: 'jsonb',
    default: () => "'[]'::jsonb",
  })
  restrictedActions!: string[];
  @Column({ name: 'restriction_until', type: 'timestamptz', nullable: true })
  restrictionUntil!: Date | null;
  @Column({ length: 20, default: 'ACTIVE' }) status!: string;
  @Column({ name: 'created_by', type: 'uuid' }) createdBy!: string;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}

@Entity('reputation_adjustments')
export class ReputationAdjustmentEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'user_id', type: 'uuid' }) userId!: string;
  @Column({ name: 'adjusted_by', type: 'uuid' }) adjustedBy!: string;
  @Column({ type: 'numeric', precision: 5, scale: 2 }) delta!: string;
  @Column({ type: 'text' }) reason!: string;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}

@Entity('reputation_disputes')
export class ReputationDisputeEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'external_dispute_id', length: 120, unique: true })
  externalDisputeId!: string;
  @Column({ name: 'rating_id', type: 'uuid' }) ratingId!: string;
  @Column({ type: 'varchar', length: 30, nullable: true }) outcome!:
    string | null;
  @Column({ name: 'resolution_note', type: 'text', nullable: true })
  resolutionNote!: string | null;
  @Column({ name: 'resolved_by', type: 'uuid', nullable: true }) resolvedBy!:
    string | null;
  @Column({ name: 'resolved_at', type: 'timestamptz', nullable: true })
  resolvedAt!: Date | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}

export const IDENTITY_ENTITIES = [
  UserEntity,
  RoleEntity,
  PrivilegeEntity,
  UserRoleEntity,
  RolePrivilegeEntity,
  AuthSessionEntity,
  SellerUpgradeRequestEntity,
  PasswordResetTokenEntity,
  LoginAttemptEntity,
  AuditLogEntity,
  OutboxEventEntity,
  SystemConfigEntity,
  UserAddressEntity,
  ReputationTransactionEntity,
  UserReputationSummaryEntity,
  UserReputationHistoryEntity,
  UserRatingEntity,
  ReputationPenaltyEntity,
  ReputationAdjustmentEntity,
  ReputationDisputeEntity,
] as const;
