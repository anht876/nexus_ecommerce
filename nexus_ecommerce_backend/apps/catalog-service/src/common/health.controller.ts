import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { DataSource } from 'typeorm';
import { CatalogConfigEntity } from '../database/entities/catalog-config.entity.js';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private readonly db: DataSource) {}

  @Get('live')
  @ApiOperation({ summary: 'Liveness probe: process is serving HTTP requests' })
  live() {
    return { status: 'ok', service: 'catalog-service' };
  }

  @Get('ready')
  @ApiOperation({
    summary: 'Readiness probe: checks the Catalog database connection',
  })
  async ready() {
    await this.db
      .getRepository(CatalogConfigEntity)
      .createQueryBuilder('c')
      .select('1', 'ok')
      .limit(1)
      .getRawOne();

    return {
      status: 'ready',
      checks: { catalogDatabase: 'UP' },
      checkedAt: new Date().toISOString(),
    };
  }
}
