import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Ip,
  Patch,
  Query,
  Req,
  UseGuards,
  Param,
  NotFoundException,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProperty,
  ApiTags,
} from '@nestjs/swagger';
import { IsDefined } from 'class-validator';
import { DataSource } from 'typeorm';
import {
  AuditLogEntity,
  SystemConfigEntity,
} from '../database/entities/identity.entities.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import type { AuthenticatedRequest } from './jwt-auth.guard.js';
import { PrivilegeGuard } from './privilege.guard.js';
import { RequirePrivileges } from './require-privilege.decorator.js';
import { writeAudit, writeOutbox } from './audit.util.js';

class UpdateSystemConfigDto {
  @ApiProperty({
    description:
      'New JSON-compatible value. Example: true, 60, "GHN", or ["GHN","GHTK"]',
  })
  @IsDefined()
  configValue!: unknown;
}

@ApiTags('Admin - System')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PrivilegeGuard)
@Controller('admin')
export class AdminSystemController {
  constructor(private readonly db: DataSource) {}

  @Get('system/configs')
  @RequirePrivileges('SYSTEM.CONFIG.VIEW')
  @ApiOperation({
    summary: 'List system configuration values defined by the SRS',
  })
  async listConfigs(@Query('search') search?: string) {
    const query = this.db
      .getRepository(SystemConfigEntity)
      .createQueryBuilder('c')
      .select('c.configKey', 'config_key')
      .addSelect('c.configValue', 'config_value')
      .addSelect('c.description', 'description')
      .addSelect('c.updatedAt', 'updated_at');
    if (search?.trim()) {
      query.where(
        '(c.configKey ILIKE :search OR c.description ILIKE :search)',
        { search: `%${search.trim()}%` },
      );
    }
    const rows = await query.orderBy('c.configKey', 'ASC').getRawMany();
    return { items: rows, total: rows.length, empty: rows.length === 0 };
  }

  @Patch('system/configs/:key')
  @RequirePrivileges('SYSTEM.CONFIG.UPDATE')
  @ApiOperation({ summary: 'Update a known system configuration value' })
  async updateConfig(
    @Param('key') key: string,
    @Body() dto: UpdateSystemConfigDto,
    @Req() req: AuthenticatedRequest,
    @Ip() ip: string,
  ) {
    const existing = await this.db
      .getRepository(SystemConfigEntity)
      .findOne({ where: { configKey: key } });
    if (!existing)
      throw new NotFoundException({
        code: 'SYSTEM_CONFIG_NOT_FOUND',
        message: 'Unknown configuration key.',
      });
    const oldValue = existing.configValue;
    const isObject = (value: unknown) =>
      value !== null && typeof value === 'object' && !Array.isArray(value);
    const oldKind = Array.isArray(oldValue)
      ? 'array'
      : oldValue === null
        ? 'null'
        : typeof oldValue;
    const newKind = Array.isArray(dto.configValue)
      ? 'array'
      : dto.configValue === null
        ? 'null'
        : typeof dto.configValue;
    const thresholdsMayBeConfigured =
      key === 'TRUST_LEVEL_THRESHOLDS' &&
      ((typeof dto.configValue === 'string' &&
        dto.configValue === 'CONFIGURED') ||
        isObject(dto.configValue));
    if (oldKind !== newKind && !thresholdsMayBeConfigured) {
      throw new BadRequestException({
        code: 'SYSTEM_CONFIG_TYPE_MISMATCH',
        message: `Configuration ${key} expects a value of type ${oldKind}.`,
      });
    }
    await this.db.transaction(async (manager) => {
      await manager
        .getRepository(SystemConfigEntity)
        .createQueryBuilder()
        .update(SystemConfigEntity)
        .set({
          configValue: dto.configValue,
          updatedBy: req.user.id,
          updatedAt: () => 'NOW()',
        })
        .where('config_key = :key', { key })
        .execute();
      await writeAudit(
        manager,
        req.user.id,
        'SystemConfigUpdated',
        'SYSTEM_CONFIG',
        key,
        { configValue: dto.configValue },
        ip,
      );
      await writeOutbox(manager, 'SystemConfigUpdated', 'SYSTEM_CONFIG', key, {
        key,
        configValue: dto.configValue,
        updatedBy: req.user.id,
      });
    });
    return this.db
      .getRepository(SystemConfigEntity)
      .createQueryBuilder('c')
      .select('c.configKey', 'config_key')
      .addSelect('c.configValue', 'config_value')
      .addSelect('c.description', 'description')
      .addSelect('c.updatedBy', 'updated_by')
      .addSelect('c.updatedAt', 'updated_at')
      .where('c.configKey = :key', { key })
      .getRawOne();
  }

  @Get('audit-logs')
  @RequirePrivileges('AUDIT_LOG.VIEW')
  @ApiOperation({ summary: 'List immutable audit records, newest first' })
  async listAuditLogs(
    @Query('action') action?: string,
    @Query('entityType') entityType?: string,
    @Query('page') pageInput?: string,
    @Query('limit') limitInput?: string,
  ) {
    const page = Math.max(1, Number(pageInput) || 1);
    const limit = Math.min(100, Math.max(1, Number(limitInput) || 20));
    const base = this.db.getRepository(AuditLogEntity).createQueryBuilder('a');
    if (action)
      base.andWhere('a.action ILIKE :action', { action: `%${action}%` });
    if (entityType) base.andWhere('a.entityType = :entityType', { entityType });
    const total = await base.clone().getCount();
    const rows = await base
      .clone()
      .select('a.id', 'id')
      .addSelect('a.actorUserId', 'actor_user_id')
      .addSelect('a.action', 'action')
      .addSelect('a.entityType', 'entity_type')
      .addSelect('a.entityId', 'entity_id')
      .addSelect('a.details', 'details')
      .addSelect('a.ipAddress', 'ip_address')
      .addSelect('a.createdAt', 'created_at')
      .orderBy('a.createdAt', 'DESC')
      .take(limit)
      .skip((page - 1) * limit)
      .getRawMany();
    return {
      items: rows,
      pagination: { page, limit, total },
      empty: rows.length === 0,
    };
  }

  @Get('system/health')
  @RequirePrivileges('SYSTEM.HEALTH.VIEW')
  @ApiOperation({
    summary: 'Report this Identity Service and its database health',
  })
  async health() {
    await this.db
      .getRepository(SystemConfigEntity)
      .createQueryBuilder('c')
      .select('1', 'ok')
      .limit(1)
      .getRawOne();
    return {
      service: 'identity-service',
      status: 'UP',
      database: 'UP',
      checkedAt: new Date().toISOString(),
    };
  }
}

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private readonly db: DataSource) {}

  @Get('live')
  @ApiOperation({ summary: 'Liveness probe: process is serving HTTP requests' })
  live() {
    return { status: 'ok', service: 'identity-service' };
  }

  @Get('ready')
  @ApiOperation({
    summary: 'Readiness probe: checks the Identity database connection',
  })
  async ready() {
    await this.db
      .getRepository(SystemConfigEntity)
      .createQueryBuilder('c')
      .select('1', 'ok')
      .limit(1)
      .getRawOne();
    return {
      status: 'ready',
      checks: { identityDatabase: 'UP' },
      checkedAt: new Date().toISOString(),
    };
  }
}
