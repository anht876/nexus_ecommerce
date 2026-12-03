import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { DataSource } from 'typeorm';

@ApiTags('Health')
@Controller('health')
export class CommerceHealthController {
  constructor(private readonly db: DataSource) {}

  @Get()
  @ApiOperation({ summary: 'Check Commerce service and database health' })
  @ApiResponse({ status: 200, description: 'Commerce database is reachable.' })
  @ApiResponse({
    status: 503,
    description: 'Commerce database is unavailable.',
  })
  async getHealth(): Promise<{ status: 'ok'; database: 'up' }> {
    try {
      await this.db.query('SELECT 1');
      return { status: 'ok', database: 'up' };
    } catch (error) {
      throw new ServiceUnavailableException(
        {
          code: 'COMMERCE_DATABASE_UNAVAILABLE',
          message: 'Commerce database health check failed.',
        },
        { cause: error },
      );
    }
  }
}
