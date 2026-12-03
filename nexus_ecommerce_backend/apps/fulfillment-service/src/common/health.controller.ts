import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { DataSource } from 'typeorm';
import { WarehouseEntity } from '../database/entities/fulfillment.entities.js';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private readonly db: DataSource) {}

  @Get('live')
  @ApiOperation({ summary: 'Liveness probe: process is serving HTTP requests' })
  live() {
    return { status: 'ok', service: 'fulfillment-service' };
  }

  @Get('ready')
  @ApiOperation({
    summary:
      'Readiness probe: verifies the Fulfillment database and the default warehouse',
    description:
      'Fails with 503 when the schema is missing (42P01) or when no active default warehouse exists. ' +
      'The seed at database/fulfillment-migrations/002_seed_default_warehouse.sql must succeed before ' +
      'checkout integration (Commerce fulfillment-inventory.client.ts) can safely reserve inventory.',
  })
  async ready() {
    await this.db
      .getRepository(WarehouseEntity)
      .createQueryBuilder('w')
      .select('1', 'ok')
      .limit(1)
      .getRawOne();

    let defaultWh: WarehouseEntity | null = null;
    try {
      defaultWh = await this.db.getRepository(WarehouseEntity).findOne({
        where: { isDefault: true, status: 'ACTIVE' },
        select: { id: true, code: true },
      });
    } catch (err) {
      if ((err as { code?: string }).code === '42P01') {
        throw new ServiceUnavailableException({
          code: 'FULFILLMENT_SCHEMA_MISSING',
          message:
            'fulfillment.warehouses is missing. Run `npm run fulfillment:setup` to apply migrations.',
        });
      }
      throw err;
    }

    if (!defaultWh) {
      throw new ServiceUnavailableException({
        code: 'FULFILLMENT_DEFAULT_WAREHOUSE_MISSING',
        message:
          'No active default warehouse exists. Apply database/fulfillment-migrations/002_seed_default_warehouse.sql (or run `npm run fulfillment:setup`).',
      });
    }

    return {
      status: 'ready',
      checks: {
        fulfillmentDatabase: 'UP',
        defaultWarehouse: 'PRESENT',
      },
      defaultWarehouse: { id: defaultWh.id, code: defaultWh.code },
      checkedAt: new Date().toISOString(),
    };
  }
}
