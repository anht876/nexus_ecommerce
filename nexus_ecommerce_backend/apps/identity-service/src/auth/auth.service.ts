import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { randomBytes, randomUUID } from 'node:crypto';
import * as bcrypt from 'bcryptjs';
import { DataSource, EntityManager } from 'typeorm';
import {
  AuthSessionEntity,
  LoginAttemptEntity,
  PasswordResetTokenEntity,
  RoleEntity,
  SystemConfigEntity,
  UserEntity,
  UserReputationSummaryEntity,
  UserRoleEntity,
  RolePrivilegeEntity,
  PrivilegeEntity,
} from '../database/entities/identity.entities.js';
import { DataEncryptionService } from '../common/data-encryption.service.js';
import {
  isUniqueViolation,
  writeAudit,
  writeOutbox,
} from '../common/audit.util.js';
import { IdentityRealtimePublisher } from '../common/identity-realtime.publisher.js';
import { RegisterDto, ResetPasswordDto } from './dto/auth.dto.js';

type AccountMode = 'BUYER' | 'SELLER';
type UserRow = {
  id: string;
  email: string;
  phone: string;
  full_name: string;
  identity_number_ciphertext: string;
  gender: string;
  address: string;
  date_of_birth: string;
  status: string;
  last_login_at: Date | null;
  created_at: Date;
  password_hash?: string;
  normalized_email?: string;
  locked_until?: Date | null;
  deleted_at?: Date | null;
};

@Injectable()
export class AuthService {
  constructor(
    private readonly db: DataSource,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly encryption: DataEncryptionService,
    private readonly realtime: IdentityRealtimePublisher,
  ) {}

  private availableModes(roles: string[]): AccountMode[] {
    return (['BUYER', 'SELLER'] as const).filter((mode) =>
      roles.includes(mode),
    );
  }

  private resolveActiveMode(
    roles: string[],
    preferred?: string | null,
  ): AccountMode | null {
    const modes = this.availableModes(roles);
    if (preferred && modes.includes(preferred as AccountMode))
      return preferred as AccountMode;
    if (modes.includes('BUYER')) return 'BUYER';
    return modes[0] ?? null;
  }

  private async configValue<T>(
    key: string,
    fallback: T,
    executor: EntityManager = this.db.manager,
  ): Promise<T> {
    const row = await executor
      .getRepository(SystemConfigEntity)
      .findOne({ where: { configKey: key } });
    return (row?.configValue ?? fallback) as T;
  }

  private async rolesAndPermissions(
    userId: string,
    executor: EntityManager = this.db.manager,
  ): Promise<{ roles: string[]; permissions: string[] }> {
    const roleRows = await executor
      .getRepository(RoleEntity)
      .createQueryBuilder('r')
      .innerJoin(UserRoleEntity, 'ur', 'ur.roleId = r.id')
      .select('r.code', 'code')
      .where('ur.userId = :userId', { userId })
      .andWhere('r.isDeleted = FALSE')
      .orderBy('r.code', 'ASC')
      .getRawMany<{ code: string }>();
    const permissionRows = await executor
      .getRepository(PrivilegeEntity)
      .createQueryBuilder('p')
      .innerJoin(RolePrivilegeEntity, 'rp', 'rp.privilegeId = p.id')
      .innerJoin(RoleEntity, 'r', 'r.id = rp.roleId')
      .innerJoin(UserRoleEntity, 'ur', 'ur.roleId = r.id')
      .select('p.code', 'code')
      .where('ur.userId = :userId', { userId })
      .andWhere('r.isDeleted = FALSE')
      .distinct(true)
      .orderBy('p.code', 'ASC')
      .getRawMany<{ code: string }>();
    return {
      roles: roleRows.map((row) => row.code),
      permissions: permissionRows.map((row) => row.code),
    };
  }

  private userSelect(executor: EntityManager, userId: string) {
    return (
      executor
        .getRepository(UserEntity)
        .createQueryBuilder('u')
        .select('u.id', 'id')
        .addSelect('u.email', 'email')
        .addSelect('u.phone', 'phone')
        .addSelect('u.fullName', 'full_name')
        .addSelect('u.identityNumberCiphertext', 'identity_number_ciphertext')
        .addSelect('u.gender', 'gender')
        .addSelect('u.address', 'address')
        // PostgreSQL DATE is projected as text to avoid timezone shifts during JSON serialization.
        .addSelect("TO_CHAR(u.dateOfBirth, 'YYYY-MM-DD')", 'date_of_birth')
        .addSelect('u.status', 'status')
        .addSelect('u.lastLoginAt', 'last_login_at')
        .addSelect('u.createdAt', 'created_at')
        .addSelect('u.passwordHash', 'password_hash')
        .addSelect('u.normalizedEmail', 'normalized_email')
        .addSelect('u.lockedUntil', 'locked_until')
        .addSelect('u.deletedAt', 'deleted_at')
        .where('u.id = :userId', { userId })
    );
  }

  private safeUser(
    row: UserRow,
    roles: string[] = [],
    includeIdentityNumber = true,
  ): Record<string, unknown> {
    return {
      id: row.id,
      email: row.email,
      phone: row.phone,
      fullName: row.full_name,
      ...(includeIdentityNumber
        ? {
            identityNumber: this.encryption.decrypt(
              row.identity_number_ciphertext,
            ),
          }
        : {}),
      gender: row.gender,
      address: row.address,
      dateOfBirth: row.date_of_birth,
      status: row.status,
      roles,
      lastLoginAt: row.last_login_at,
      createdAt: row.created_at,
    };
  }

  async register(dto: RegisterDto, ip?: string) {
    const allow = await this.configValue<boolean>(
      'ALLOW_SELF_REGISTRATION',
      true,
    );
    if (!allow)
      throw new ForbiddenException({
        code: 'SELF_REGISTRATION_DISABLED',
        message: 'Self-registration is disabled.',
      });

    const email = dto.email.trim();
    const normalizedEmail = email.toLowerCase();
    const phone = dto.phone.trim();
    const normalizedIdentity = dto.identityNumber.trim().toUpperCase();
    const passwordHash = await bcrypt.hash(dto.password, 12);
    let userId: string;
    try {
      userId = await this.db.transaction(async (manager) => {
        const user = await manager.getRepository(UserEntity).save(
          manager.getRepository(UserEntity).create({
            email,
            normalizedEmail,
            phone,
            fullName: dto.fullName.trim(),
            identityNumberCiphertext: this.encryption.encrypt(
              dto.identityNumber,
            ),
            identityNumberHash:
              this.encryption.hashIdentity(normalizedIdentity),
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
        const id = user.id;
        const defaultRole = await this.configValue<string>(
          'DEFAULT_USER_ROLE',
          'BUYER',
          manager,
        );
        const role = await manager
          .getRepository(RoleEntity)
          .findOne({ where: { code: defaultRole, isDeleted: false } });
        if (!role)
          throw new Error(
            `DEFAULT_USER_ROLE=${defaultRole} is not seeded in roles`,
          );
        await manager
          .getRepository(UserRoleEntity)
          .insert({ userId: id, roleId: role.id, assignedBy: null });
        await manager
          .getRepository(UserReputationSummaryEntity)
          .createQueryBuilder()
          .insert()
          .values({ userId: id, score: '50', trustLevel: 'STANDARD' })
          .orIgnore()
          .execute();
        await writeAudit(
          manager,
          id,
          'UserRegistered',
          'USER',
          id,
          { email: normalizedEmail },
          ip,
        );
        await writeOutbox(manager, 'UserRegistered', 'USER', id, {
          userId: id,
          email: normalizedEmail,
          fullName: dto.fullName.trim(),
        });
        return id;
      });
    } catch (error) {
      if (isUniqueViolation(error))
        throw new ConflictException({
          code: 'USER_ALREADY_EXISTS',
          message: 'Email, phone, or identity number is already registered.',
        });
      throw error;
    }
    const user = await this.userSelect(
      this.db.manager,
      userId,
    ).getRawOne<UserRow>();
    const authz = await this.rolesAndPermissions(userId);
    if (!user) throw new Error('Created user could not be loaded.');
    return {
      user: this.safeUser(user, authz.roles),
      message: 'User account created successfully. Please log in.',
    };
  }

  async login(
    dto: { username: string; password: string; deviceInfo?: string },
    ip?: string,
  ) {
    const usernameRaw = dto.username.trim();
    const normalizedUsername = usernameRaw.toLowerCase();
    const maxAttemptsForUsername = await this.configValue<number>(
      'MAX_LOGIN_ATTEMPTS',
      5,
    );
    const recentFailures = await this.db
      .getRepository(LoginAttemptEntity)
      .createQueryBuilder('la')
      .where('la.normalizedUsername = :username', {
        username: normalizedUsername,
      })
      .andWhere('la.succeeded = FALSE')
      .andWhere("la.attemptedAt > NOW() - INTERVAL '15 minutes'")
      .getCount();
    if (recentFailures >= maxAttemptsForUsername) {
      throw new HttpException(
        {
          code: 'ACCOUNT_TEMPORARILY_LOCKED',
          message: 'Too many failed login attempts. Try again in 15 minutes.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const user = await this.db
      .getRepository(UserEntity)
      .createQueryBuilder('u')
      .where(
        '(u.normalizedEmail = :normalizedUsername OR u.phone = :usernameRaw)',
        { normalizedUsername, usernameRaw },
      )
      .andWhere('u.deletedAt IS NULL')
      .getOne();
    if (!user) {
      await this.db.transaction(async (manager) => {
        await manager.getRepository(LoginAttemptEntity).insert({
          normalizedUsername,
          succeeded: false,
          ipAddress: ip || null,
        });
        await writeAudit(
          manager,
          null,
          'UserLoginFailed',
          'AUTH',
          null,
          { username: normalizedUsername, reason: 'ACCOUNT_NOT_FOUND' },
          ip,
        );
      });
      throw new UnauthorizedException({
        code: 'AUTH_INVALID_CREDENTIALS',
        message: 'Username or password is incorrect.',
      });
    }
    if (user.status !== 'ACTIVE') {
      await this.db.transaction((manager) =>
        writeAudit(
          manager,
          null,
          'UserLoginFailed',
          'AUTH',
          user.id,
          { username: normalizedUsername, reason: 'ACCOUNT_NOT_ACTIVE' },
          ip,
        ),
      );
      throw new ForbiddenException({
        code: 'ACCOUNT_NOT_ACTIVE',
        message: 'This account is not active.',
      });
    }
    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      throw new HttpException(
        {
          code: 'ACCOUNT_TEMPORARILY_LOCKED',
          message: 'Too many failed login attempts. Try again later.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const valid = await bcrypt.compare(dto.password, user.passwordHash);
    await this.db
      .getRepository(LoginAttemptEntity)
      .insert({ normalizedUsername, succeeded: valid, ipAddress: ip || null });
    if (!valid) {
      await this.db.transaction((manager) =>
        writeAudit(
          manager,
          null,
          'UserLoginFailed',
          'AUTH',
          user.id,
          { username: normalizedUsername, reason: 'INVALID_CREDENTIALS' },
          ip,
        ),
      );
      const maxAttempts = await this.configValue<number>(
        'MAX_LOGIN_ATTEMPTS',
        5,
      );
      const failed = await this.db
        .getRepository(UserEntity)
        .createQueryBuilder()
        .update(UserEntity)
        .set({
          failedLoginAttempts: () => 'failed_login_attempts + 1',
          lockedUntil: () =>
            `CASE WHEN failed_login_attempts + 1 >= ${Math.max(1, Math.floor(maxAttempts))} THEN NOW() + INTERVAL '15 minutes' ELSE locked_until END`,
          updatedAt: () => 'NOW()',
        })
        .where('id = :id', { id: user.id })
        .returning(['failed_login_attempts'])
        .execute();
      if (Number(failed.raw?.[0]?.failed_login_attempts || 0) >= maxAttempts) {
        throw new HttpException(
          {
            code: 'ACCOUNT_TEMPORARILY_LOCKED',
            message: 'Too many failed login attempts. Try again in 15 minutes.',
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      throw new UnauthorizedException({
        code: 'AUTH_INVALID_CREDENTIALS',
        message: 'Username or password is incorrect.',
      });
    }

    const result = await this.db.transaction(async (manager) => {
      await manager
        .getRepository(UserEntity)
        .createQueryBuilder()
        .update(UserEntity)
        .set({
          failedLoginAttempts: 0,
          lockedUntil: null,
          lastLoginAt: () => 'NOW()',
          updatedAt: () => 'NOW()',
        })
        .where('id = :id', { id: user.id })
        .execute();
      const authz = await this.rolesAndPermissions(user.id, manager);
      const tokens = await this.createSession(
        manager,
        {
          id: user.id,
          email: user.email,
          full_name: user.fullName,
        },
        authz.roles,
        authz.permissions,
        dto.deviceInfo,
        ip,
      );
      await writeAudit(
        manager,
        user.id,
        'UserLoggedIn',
        'USER',
        user.id,
        { username: normalizedUsername },
        ip,
      );
      await writeOutbox(manager, 'UserLoggedIn', 'USER', user.id, {
        userId: user.id,
        email: user.email,
      });
      const updatedUser = await this.userSelect(
        manager,
        user.id,
      ).getRawOne<UserRow>();
      if (!updatedUser)
        throw new Error('Authenticated user could not be loaded.');
      return {
        ...tokens,
        user: this.safeUser(updatedUser, authz.roles, false),
        userId: user.id,
      };
    });
    await this.realtime.publishToUser(
      'identity.session.created',
      result.userId,
      {
        sessionId: result.sessionId,
        reason: 'LOGIN',
      },
    );
    const { sessionId: _sessionId, userId: _userId, ...response } = result;
    return response;
  }

  private async createSession(
    manager: EntityManager,
    user: { id: string; email: string; full_name: string },
    roles: string[],
    permissions: string[],
    deviceInfo?: string,
    ip?: string,
    tokenFamily?: string,
    preferredMode?: string | null,
  ) {
    const sessionId = randomUUID();
    const family = tokenFamily || randomUUID();
    const refreshToken = randomBytes(48).toString('base64url');
    const refreshHash = this.encryption.hashOpaqueToken(refreshToken);
    const refreshDays = Number(this.config.get('REFRESH_TOKEN_DAYS') || 7);
    const expiresAt = new Date(Date.now() + refreshDays * 24 * 60 * 60 * 1000);
    const activeMode = this.resolveActiveMode(roles, preferredMode);
    await manager.getRepository(AuthSessionEntity).insert({
      id: sessionId,
      userId: user.id,
      refreshTokenHash: refreshHash,
      tokenFamily: family,
      deviceInfo: deviceInfo || null,
      ipAddress: ip || null,
      expiresAt,
      activeMode,
      revokedAt: null,
      replacedBySessionId: null,
      lastUsedAt: null,
    });
    const accessMinutes = Number(
      await this.configValue<number>(
        'ACCESS_TOKEN_EXPIRY_MINUTES',
        Number(this.config.get('JWT_ACCESS_TOKEN_MINUTES') || 60),
        manager,
      ),
    );
    const accessToken = await this.jwt.signAsync(
      {
        sub: user.id,
        email: user.email,
        fullName: user.full_name,
        roles,
        permissions,
        sid: sessionId,
      },
      {
        expiresIn: accessMinutes * 60,
        issuer:
          this.config.get<string>('JWT_ISSUER') || 'nexus-identity-service',
        audience: this.config.get<string>('JWT_AUDIENCE') || 'nexus-client',
      },
    );
    return {
      sessionId,
      accessToken,
      refreshToken,
      tokenType: 'Bearer',
      expiresIn: accessMinutes * 60,
      activeMode,
      availableModes: this.availableModes(roles),
    };
  }

  async refresh(refreshToken: string, ip?: string) {
    if (!refreshToken)
      throw new UnauthorizedException({
        code: 'REFRESH_TOKEN_REQUIRED',
        message: 'A refresh token is required.',
      });
    const oldHash = this.encryption.hashOpaqueToken(refreshToken);
    const sessionTimeoutMinutes = await this.configValue<number>(
      'SESSION_TIMEOUT_MINUTES',
      30,
    );
    const result = await this.db.transaction(async (manager) => {
      const session = await manager
        .getRepository(AuthSessionEntity)
        .createQueryBuilder('s')
        .where('s.refreshTokenHash = :oldHash', { oldHash })
        .andWhere(
          'COALESCE(s.lastUsedAt, s.createdAt) > NOW() - make_interval(mins => CAST(:timeout AS int))',
          { timeout: sessionTimeoutMinutes },
        )
        .setLock('pessimistic_write')
        .getOne();
      const user = session
        ? await manager
            .getRepository(UserEntity)
            .findOne({ where: { id: session.userId } })
        : null;
      if (
        !session ||
        !user ||
        session.revokedAt ||
        session.expiresAt.getTime() <= Date.now() ||
        user.status !== 'ACTIVE' ||
        user.deletedAt
      ) {
        throw new UnauthorizedException({
          code: 'REFRESH_TOKEN_INVALID',
          message: 'Refresh token is invalid, expired, or already used.',
        });
      }
      const authz = await this.rolesAndPermissions(user.id, manager);
      const tokens = await this.createSession(
        manager,
        { id: user.id, email: user.email, full_name: user.fullName },
        authz.roles,
        authz.permissions,
        session.deviceInfo ?? undefined,
        ip,
        session.tokenFamily,
        session.activeMode,
      );
      const refreshHash = this.encryption.hashOpaqueToken(tokens.refreshToken);
      const newSession = await manager
        .getRepository(AuthSessionEntity)
        .findOne({ where: { refreshTokenHash: refreshHash } });
      if (!newSession)
        throw new Error('Replacement session could not be loaded.');
      await manager
        .getRepository(AuthSessionEntity)
        .createQueryBuilder()
        .update(AuthSessionEntity)
        .set({
          revokedAt: () => 'NOW()',
          replacedBySessionId: newSession.id,
          lastUsedAt: () => 'NOW()',
        })
        .where('id = :id', { id: session.id })
        .andWhere('revokedAt IS NULL')
        .execute();
      await writeAudit(
        manager,
        user.id,
        'RefreshTokenRotated',
        'AUTH_SESSION',
        session.id,
        {},
        ip,
      );
      return {
        ...tokens,
        user: {
          id: user.id,
          email: user.email,
          fullName: user.fullName,
          roles: authz.roles,
        },
        previousSessionId: session.id,
        userId: user.id,
      };
    });
    await this.realtime.publishToUser(
      'identity.session.revoked',
      result.userId,
      {
        sessionId: result.previousSessionId,
        reason: 'REFRESH_TOKEN_ROTATED',
      },
    );
    await this.realtime.publishToUser(
      'identity.session.created',
      result.userId,
      {
        sessionId: result.sessionId,
        reason: 'REFRESH_TOKEN_ROTATED',
      },
    );
    const {
      previousSessionId: _previousSessionId,
      userId: _userId,
      sessionId: _sessionId,
      ...response
    } = result;
    return response;
  }

  async logout(
    userId: string,
    sessionId: string,
    optionalRefreshToken?: string,
    ip?: string,
  ) {
    await this.db.transaction(async (manager) => {
      await manager
        .getRepository(AuthSessionEntity)
        .createQueryBuilder()
        .update(AuthSessionEntity)
        .set({
          revokedAt: () => 'COALESCE(revoked_at, NOW())',
          lastUsedAt: () => 'NOW()',
        })
        .where('id = :sessionId AND user_id = :userId', { sessionId, userId })
        .execute();
      if (optionalRefreshToken) {
        await manager
          .getRepository(AuthSessionEntity)
          .createQueryBuilder()
          .update(AuthSessionEntity)
          .set({ revokedAt: () => 'COALESCE(revoked_at, NOW())' })
          .where('user_id = :userId AND refresh_token_hash = :hash', {
            userId,
            hash: this.encryption.hashOpaqueToken(optionalRefreshToken),
          })
          .execute();
      }
      await writeAudit(
        manager,
        userId,
        'UserLoggedOut',
        'AUTH_SESSION',
        sessionId,
        {},
        ip,
      );
      await writeOutbox(manager, 'UserLoggedOut', 'USER', userId, {
        userId,
        sessionId,
      });
    });
    await this.realtime.publishToUser('identity.session.revoked', userId, {
      sessionId,
      reason: 'LOGOUT',
    });
    return { message: 'Logged out successfully.' };
  }

  async listUserSessions(userId: string, currentSessionId: string) {
    const timeoutValue = await this.configValue<number>(
      'SESSION_TIMEOUT_MINUTES',
      30,
    );
    const sessionTimeoutMinutes = Math.max(1, Number(timeoutValue) || 30);
    const rows = await this.db
      .getRepository(AuthSessionEntity)
      .createQueryBuilder('s')
      .select('s.id', 'id')
      .addSelect('s.deviceInfo', 'device_info')
      .addSelect('host(s.ipAddress)', 'ip_address')
      .addSelect('s.activeMode', 'active_mode')
      .addSelect('s.createdAt', 'created_at')
      .addSelect('s.lastUsedAt', 'last_used_at')
      .addSelect('s.expiresAt', 'expires_at')
      .addSelect('s.revokedAt', 'revoked_at')
      .addSelect(
        `CASE WHEN s.revokedAt IS NOT NULL THEN 'REVOKED' WHEN s.expiresAt <= NOW() THEN 'EXPIRED' WHEN COALESCE(s.lastUsedAt, s.createdAt) <= NOW() - make_interval(mins => CAST(:timeout AS int)) THEN 'IDLE_TIMEOUT' ELSE 'ACTIVE' END`,
        'status',
      )
      .where('s.userId = :userId', { userId })
      .setParameter('timeout', sessionTimeoutMinutes)
      .orderBy('COALESCE(s.lastUsedAt, s.createdAt)', 'DESC')
      .addOrderBy('s.createdAt', 'DESC')
      .limit(100)
      .getRawMany<any>();
    const items = rows.map((row) => ({
      id: row.id,
      deviceInfo: row.device_info,
      ipAddress: row.ip_address,
      activeMode: row.active_mode ?? null,
      createdAt: row.created_at,
      lastUsedAt: row.last_used_at,
      expiresAt: row.expires_at,
      revokedAt: row.revoked_at,
      status: row.status,
      isCurrent: row.id === currentSessionId,
      canRevoke: row.revoked_at == null,
    }));
    return { items, total: items.length, empty: items.length === 0 };
  }

  async revokeUserSession(
    userId: string,
    targetSessionId: string,
    currentSessionId: string,
    ip?: string,
  ) {
    const result = await this.db.transaction(async (manager) => {
      const session = await manager
        .getRepository(AuthSessionEntity)
        .createQueryBuilder('s')
        .select(['s.id', 's.revokedAt'])
        .where('s.id = :targetSessionId AND s.userId = :userId', {
          targetSessionId,
          userId,
        })
        .setLock('pessimistic_write')
        .getOne();
      if (!session)
        throw new NotFoundException({
          code: 'SESSION_NOT_FOUND',
          message: 'Session not found.',
        });
      const alreadyRevoked = session.revokedAt != null;
      if (!alreadyRevoked) {
        await manager
          .getRepository(AuthSessionEntity)
          .createQueryBuilder()
          .update(AuthSessionEntity)
          .set({
            revokedAt: () => 'NOW()',
            lastUsedAt: () => 'COALESCE(last_used_at, NOW())',
          })
          .where(
            'id = :targetSessionId AND user_id = :userId AND revoked_at IS NULL',
            { targetSessionId, userId },
          )
          .execute();
        await writeAudit(
          manager,
          userId,
          'UserSessionRevoked',
          'AUTH_SESSION',
          targetSessionId,
          { currentSession: targetSessionId === currentSessionId },
          ip,
        );
        await writeOutbox(
          manager,
          'UserLoggedOut',
          'AUTH_SESSION',
          targetSessionId,
          {
            userId,
            sessionId: targetSessionId,
            reason: 'USER_REVOKED_SESSION',
          },
        );
      }
      return {
        sessionId: targetSessionId,
        revoked: true,
        alreadyRevoked,
        currentSession: targetSessionId === currentSessionId,
        message:
          targetSessionId === currentSessionId
            ? 'Current session revoked. Clear the stored token pair on the client.'
            : 'Session revoked successfully.',
      };
    });
    if (!result.alreadyRevoked) {
      await this.realtime.publishToUser('identity.session.revoked', userId, {
        sessionId: targetSessionId,
        reason: 'USER_REVOKED_SESSION',
      });
    }
    return result;
  }

  async forgotPassword(emailInput: string, ip?: string) {
    const normalizedEmail = (emailInput || '').trim().toLowerCase();
    const generic = {
      message:
        'If the address is registered, password reset instructions will be sent.',
    };
    if (!normalizedEmail)
      throw new BadRequestException({
        code: 'EMAIL_REQUIRED',
        message: 'Email is required.',
      });
    const user = await this.db
      .getRepository(UserEntity)
      .createQueryBuilder('u')
      .where('u.normalizedEmail = :normalizedEmail', { normalizedEmail })
      .andWhere("u.status = 'ACTIVE'")
      .andWhere('u.deletedAt IS NULL')
      .getOne();
    if (!user) return generic;

    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = this.encryption.hashOpaqueToken(rawToken);
    const minutes = Number(
      this.config.get('PASSWORD_RESET_TOKEN_MINUTES') || 30,
    );
    await this.db.transaction(async (manager) => {
      await manager
        .getRepository(PasswordResetTokenEntity)
        .createQueryBuilder()
        .update(PasswordResetTokenEntity)
        .set({ usedAt: () => 'NOW()' })
        .where('user_id = :userId AND used_at IS NULL', { userId: user.id })
        .execute();
      await manager.getRepository(PasswordResetTokenEntity).insert({
        userId: user.id,
        tokenHash,
        expiresAt: new Date(Date.now() + minutes * 60_000),
        usedAt: null,
        requestedIp: ip || null,
      });
      await writeAudit(
        manager,
        null,
        'PasswordResetRequested',
        'USER',
        user.id,
        {},
        ip,
      );
      await writeOutbox(manager, 'PasswordResetRequested', 'USER', user.id, {
        userId: user.id,
        email: user.email,
        resetTokenEncrypted: this.encryption.encrypt(rawToken),
        expiresInMinutes: minutes,
      });
    });
    if (
      this.config.get<string>('NODE_ENV') !== 'production' &&
      this.config.get<string>('ALLOW_DEV_RESET_TOKEN') === 'true'
    ) {
      return {
        ...generic,
        development: { resetToken: rawToken, expiresInMinutes: minutes },
      };
    }
    return generic;
  }

  async resetPassword(dto: ResetPasswordDto, ip?: string) {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const tokenHash = this.encryption.hashOpaqueToken(dto.resetToken);
    const passwordHash = await bcrypt.hash(dto.newPassword, 12);
    const resetUserId = await this.db.transaction(async (manager) => {
      const record = await manager
        .getRepository(PasswordResetTokenEntity)
        .createQueryBuilder('prt')
        .innerJoin(UserEntity, 'u', 'u.id = prt.userId')
        .select('prt.id', 'reset_id')
        .addSelect('prt.userId', 'user_id')
        .addSelect('u.passwordHash', 'password_hash')
        .addSelect('u.email', 'email')
        .where('u.normalizedEmail = :normalizedEmail', { normalizedEmail })
        .andWhere('prt.tokenHash = :tokenHash', { tokenHash })
        .andWhere('prt.usedAt IS NULL')
        .andWhere('prt.expiresAt > NOW()')
        .andWhere("u.status = 'ACTIVE'")
        .andWhere('u.deletedAt IS NULL')
        .setLock('pessimistic_write', undefined, ['prt'])
        .getRawOne<{
          reset_id: string;
          user_id: string;
          password_hash: string;
          email: string;
        }>();
      if (!record)
        throw new BadRequestException({
          code: 'PASSWORD_RESET_TOKEN_INVALID',
          message: 'Reset token is invalid, expired, or already used.',
        });
      if (await bcrypt.compare(dto.newPassword, record.password_hash))
        throw new BadRequestException({
          code: 'PASSWORD_UNCHANGED',
          message: 'New password must be different from the current password.',
        });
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
        .where('id = :id', { id: record.user_id })
        .execute();
      await manager
        .getRepository(PasswordResetTokenEntity)
        .createQueryBuilder()
        .update(PasswordResetTokenEntity)
        .set({ usedAt: () => 'NOW()' })
        .where('id = :id', { id: record.reset_id })
        .execute();
      await manager
        .getRepository(PasswordResetTokenEntity)
        .createQueryBuilder()
        .update(PasswordResetTokenEntity)
        .set({ usedAt: () => 'NOW()' })
        .where('user_id = :userId AND used_at IS NULL', {
          userId: record.user_id,
        })
        .execute();
      await manager
        .getRepository(AuthSessionEntity)
        .createQueryBuilder()
        .update(AuthSessionEntity)
        .set({ revokedAt: () => 'COALESCE(revoked_at, NOW())' })
        .where('user_id = :userId AND revoked_at IS NULL', {
          userId: record.user_id,
        })
        .execute();
      await writeAudit(
        manager,
        record.user_id,
        'UserPasswordReset',
        'USER',
        record.user_id,
        {},
        ip,
      );
      await writeOutbox(manager, 'UserPasswordReset', 'USER', record.user_id, {
        userId: record.user_id,
        email: record.email,
      });
      return record.user_id;
    });
    await this.realtime.publishToUser(
      'identity.sessions.revoked',
      resetUserId,
      { reason: 'PASSWORD_RESET' },
    );
    return {
      message: 'Password has been reset successfully. Please log in again.',
    };
  }

  async changePassword(
    userId: string,
    newPassword: string,
    currentSessionId?: string,
    ip?: string,
  ) {
    const user = await this.db
      .getRepository(UserEntity)
      .createQueryBuilder('u')
      .select(['u.id', 'u.passwordHash'])
      .where('u.id = :userId', { userId })
      .andWhere('u.deletedAt IS NULL')
      .andWhere("u.status = 'ACTIVE'")
      .getOne();
    if (!user)
      throw new UnauthorizedException({
        code: 'USER_NOT_AVAILABLE',
        message: 'User account is not available.',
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
        .where('id = :userId', { userId })
        .execute();
      const sessionRevocation = manager
        .getRepository(AuthSessionEntity)
        .createQueryBuilder()
        .update(AuthSessionEntity)
        .set({ revokedAt: () => 'NOW()' })
        .where('user_id = :userId AND revoked_at IS NULL', { userId });
      if (currentSessionId) {
        sessionRevocation.andWhere('id <> :sessionId', {
          sessionId: currentSessionId,
        });
      }
      await sessionRevocation.execute();
      await writeAudit(
        manager,
        userId,
        'UserPasswordChanged',
        'USER',
        userId,
        {},
        ip,
      );
      await writeOutbox(manager, 'UserPasswordChanged', 'USER', userId, {
        userId,
      });
    });
    await this.realtime.publishToUser('identity.sessions.revoked', userId, {
      reason: 'PASSWORD_CHANGED',
      ...(currentSessionId ? { exceptSessionId: currentSessionId } : {}),
    });
    return { message: 'Password changed successfully.' };
  }
}
