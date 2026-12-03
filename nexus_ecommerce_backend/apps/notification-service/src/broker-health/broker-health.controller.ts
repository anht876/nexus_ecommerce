import { Controller, Get, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../common/jwt-auth.guard.js';
import { PrivilegeGuard } from '../common/privilege.guard.js';
import { RequirePrivileges } from '../common/require-privilege.decorator.js';
import { BrokerMetricsService } from './broker-metrics.service.js';
import {
  BrokerHealthService,
  type BrokerHealthStatus,
} from './broker-health.service.js';

const ACCESS_NOTE =
  'Accessible only to Admin and Support Staff through the SRS privilege SYSTEM.HEALTH.VIEW. Read-only: the DLQ inspection and replay tool is a CLI (npm run notification:dlq), not an HTTP endpoint, because the Gateway has no notification route yet.';

/**
 * Broker health and metrics API (NEB-77).
 *
 * Read-only by design. No privilege is invented: SYSTEM.HEALTH.VIEW already
 * exists in the SRS privilege matrix for Admin + Support Staff. There is no
 * write endpoint here on purpose — replaying a dead-lettered message is an
 * operational action performed with the DLQ CLI under shell access and an
 * explicit confirmation flag.
 */
@ApiTags('Broker Health')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PrivilegeGuard)
@Controller('broker')
export class BrokerHealthController {
  constructor(
    private readonly health: BrokerHealthService,
    private readonly metrics: BrokerMetricsService,
  ) {}

  @Get('health')
  @RequirePrivileges('SYSTEM.HEALTH.VIEW')
  @ApiOperation({
    summary: 'Get message broker health status',
    description:
      'Current broker state as measured by the periodic health check (AVAILABLE / UNAVAILABLE), whether broker-dependent work is currently paused, the monitoring configuration in force, and the DURABLE state read from broker_health_state (the authority that survives a restart). ' +
      ACCESS_NOTE,
  })
  @ApiResponse({
    status: 200,
    description:
      'data: { brokerId, serviceId, monitoring, state, gateAvailable, persisted, metrics }.',
  })
  @ApiResponse({
    status: 400,
    description: 'Not applicable: the endpoint takes no parameters.',
  })
  @ApiResponse({ status: 401, description: 'Missing or invalid access token.' })
  @ApiResponse({
    status: 403,
    description:
      'Token valid but missing privilege SYSTEM.HEALTH.VIEW (only Admin and Support Staff hold it).',
  })
  @ApiResponse({
    status: 404,
    description:
      'Not applicable: a singleton status resource always exists. Documented per API convention.',
  })
  @ApiResponse({
    status: 409,
    description:
      'Not applicable: the endpoint has no write side effects. Documented per API convention.',
  })
  async getStatus(): Promise<BrokerHealthStatus> {
    return this.health.getStatus();
  }

  @Get('metrics')
  @RequirePrivileges('SYSTEM.HEALTH.VIEW')
  @ApiOperation({
    summary: 'Get broker, retry and DLQ metrics',
    description:
      'Operational counters required by NEB-77: DLQ depth per queue of this service, retry counters (outbox publish retries, notification dispatch retries, reclaimed stale attempts) and broker outage timing (outage count, total/last/current outage duration, topology re-declares, consumer resubscribes). Counters are in-process and reset on restart; the durable record of an outage is broker_health_state plus the two broker-health events. ' +
      ACCESS_NOTE,
  })
  @ApiResponse({
    status: 200,
    description: 'data: { generatedAt, broker, recovery, dlq, retries }.',
  })
  @ApiResponse({
    status: 400,
    description: 'Not applicable: the endpoint takes no parameters.',
  })
  @ApiResponse({ status: 401, description: 'Missing or invalid access token.' })
  @ApiResponse({
    status: 403,
    description:
      'Token valid but missing privilege SYSTEM.HEALTH.VIEW (only Admin and Support Staff hold it).',
  })
  @ApiResponse({
    status: 404,
    description:
      'Not applicable: a singleton metrics resource always exists. Documented per API convention.',
  })
  @ApiResponse({
    status: 409,
    description:
      'Not applicable: the endpoint has no write side effects. Documented per API convention.',
  })
  async metricsSnapshot(): Promise<
    ReturnType<BrokerMetricsService['snapshot']>
  > {
    return this.metrics.snapshot();
  }
}
