import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../common/jwt-auth.guard.js';
import { PrivilegeGuard } from '../common/privilege.guard.js';
import { RequirePrivileges } from '../common/require-privilege.decorator.js';
import { LookupSkusQueryDto } from './dto/lookup-skus-query.dto.js';
import { SkusInternalService } from './skus-internal.service.js';

@ApiTags('SKUs')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PrivilegeGuard)
@RequirePrivileges('PRODUCT.LIST')
@Controller('skus')
export class SkusLookupController {
  constructor(private readonly svc: SkusInternalService) {}

  @Get('lookup')
  @ApiOperation({ summary: 'Look up product SKUs for inventory operations' })
  lookup(@Query() query: LookupSkusQueryDto) {
    return this.svc.lookupSkus(query.search);
  }
}
