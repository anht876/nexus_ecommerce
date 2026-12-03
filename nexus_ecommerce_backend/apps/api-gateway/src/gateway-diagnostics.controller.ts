import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { GatewayConfigService } from './gateway-config.service.js';
import { getGatewayRouteCatalog } from './gateway-openapi.js';
import { GATEWAY_SERVICES, type GatewayServiceName } from './gateway.types.js';

const PROBE_PATHS: Record<GatewayServiceName, string> = {
  identity: '/api/v1/health/ready',
  catalog: '/api/v1/health/ready',
  commerce: '/health',
  auction: '/auctions',
  fulfillment: '/api/v1/health/ready',
  notification: '/',
  reporting: '/',
  chat: '/api/v1/health/ready',
};

@ApiTags('Gateway diagnostics')
@Controller()
export class GatewayDiagnosticsController {
  constructor(private readonly gatewayConfig: GatewayConfigService) {}

  @Get('api/v1/_gateway/routes')
  @ApiOperation({
    summary:
      'List Gateway-routed endpoints, required privileges and current source implementation status',
  })
  getRoutes() {
    const routes = getGatewayRouteCatalog();
    const implemented = routes.filter(
      (route) => route.upstreamSourceStatus === 'implemented',
    ).length;
    const partial = routes.filter(
      (route) => route.upstreamSourceStatus === 'partial',
    ).length;
    const smokeOnly = routes.filter(
      (route) => route.upstreamSourceStatus === 'smoke-only',
    ).length;
    const policyOnly = routes.filter(
      (route) => route.upstreamSourceStatus === 'policy-only',
    ).length;
    return {
      gateway: 'nexus-api-gateway',
      note: 'Configured Gateway policy does not mean the upstream business endpoint exists. Check upstreamSourceStatus and the Swagger operation description.',
      statusDefinitions: {
        implemented:
          'A matching controller/endpoint exists in the checked-in upstream source; validate it with a real request before considering the workflow passed.',
        partial:
          'Identity/controller work exists, but a required part of the workflow is not implemented in the current source.',
        'smoke-only':
          'Only the upstream root Hello World smoke endpoint exists; no business API is implemented there.',
        'policy-only':
          'Gateway route/authorization policy exists, but the owning upstream source has no implementation for this business endpoint.',
      },
      summary: {
        routeEntries: routes.length,
        implemented,
        partial,
        smokeOnly,
        policyOnly,
      },
      routes,
    };
  }

  @Get('api/v1/_gateway/upstreams')
  @ApiOperation({
    summary:
      'Probe whether each upstream service can be reached through the configured local/network URL',
  })
  async getUpstreams() {
    const services = await Promise.all(
      GATEWAY_SERVICES.map(async (service) => this.probe(service)),
    );
    const unavailable = services.filter(
      (service) => service.status !== 'reachable',
    );
    return {
      gateway: 'nexus-api-gateway',
      status: unavailable.length ? 'degraded' : 'ok',
      checkedAt: new Date().toISOString(),
      summary: {
        total: services.length,
        reachable: services.length - unavailable.length,
        unreachable: unavailable.length,
      },
      note: 'Reachability only proves an HTTP probe responded. It does not prove business routes or cross-service workflows are implemented.',
      services,
    };
  }

  private async probe(service: GatewayServiceName) {
    const path = PROBE_PATHS[service];
    const started = Date.now();
    try {
      const url = new URL(path, this.gatewayConfig.getBaseUrl(service));
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          accept: 'application/json',
          'x-request-id': `gateway-probe-${service}`,
        },
        signal: AbortSignal.timeout(2500),
      });
      const healthy = response.ok;
      // Consume body to avoid leaving unread data on pooled sockets.
      await response.arrayBuffer().catch(() => undefined);
      return {
        service,
        status: healthy ? 'reachable' : 'unhealthy',
        httpStatus: response.status,
        latencyMs: Date.now() - started,
        probePath: path,
        probeMeaning:
          service === 'identity'
            ? 'Identity readiness, including its database connection.'
            : service === 'catalog'
              ? 'Catalog readiness, including its database connection.'
              : service === 'commerce'
                ? 'Commerce health, including its database connection.'
                : service === 'fulfillment'
                  ? 'Fulfillment readiness, including its database and active default warehouse.'
                  : service === 'chat'
                    ? 'Chat readiness, including its dedicated conversation database.'
                    : 'The current upstream root smoke endpoint only; not a business-function health check.',
      };
    } catch (error) {
      return {
        service,
        status: 'unreachable',
        httpStatus: null,
        latencyMs: Date.now() - started,
        probePath: path,
        error:
          error instanceof Error && error.name === 'TimeoutError'
            ? 'probe-timeout'
            : 'connection-failed',
        probeMeaning:
          service === 'identity'
            ? 'Identity readiness, including its database connection.'
            : service === 'catalog'
              ? 'Catalog readiness, including its database connection.'
              : service === 'commerce'
                ? 'Commerce health, including its database connection.'
                : service === 'fulfillment'
                  ? 'Fulfillment readiness, including its database and active default warehouse.'
                  : service === 'chat'
                    ? 'Chat readiness, including its dedicated conversation database.'
                    : 'The current upstream root smoke endpoint only; not a business-function health check.',
      };
    }
  }
}
