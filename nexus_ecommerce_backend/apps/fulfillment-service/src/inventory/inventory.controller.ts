import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  JwtAuthGuard,
  type AuthenticatedRequest,
} from '../common/jwt-auth.guard.js';
import { PrivilegeGuard } from '../common/privilege.guard.js';
import { RequirePrivileges } from '../common/require-privilege.decorator.js';
import { AdjustInventoryDto } from './dto/adjust-inventory.dto.js';
import { ListWarehousesQueryDto } from './dto/list-warehouses-query.dto.js';
import { ListBalancesQueryDto } from './dto/list-balances-query.dto.js';
import { ListMovementsQueryDto } from './dto/list-movements-query.dto.js';
import { InventoryService } from './inventory.service.js';

/**
 * NEX-FUL-02 — inventory adjustments for administrators and support staff.
 *
 * Privilege choice: the SRS privilege matrix does not include a dedicated
 * `INVENTORY.ADJUST` code. `SHIPPING.MANUAL_OVERRIDE` is the closest seeded
 * privilege — it is held by Admin AND Support Staff — matching the operational
 * reality that manual inventory corrections (intake, damage, write-off) are
 * performed by both roles. If a dedicated `INVENTORY.ADJUST` privilege is
 * introduced later, swap the decorator here and update the seed + gateway
 * policy in one go.
 *
 * Internal reservation APIs (FUL-03) use a separate controller under
 * `/internal/*` guarded by X-Service-Token, not JWT.
 */
@ApiTags('Inventory')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PrivilegeGuard)
@RequirePrivileges('SHIPPING.MANUAL_OVERRIDE')
@Controller('admin/inventory')
export class InventoryController {
  constructor(private readonly svc: InventoryService) {}

  @Post('adjustments')
  @ApiOperation({
    summary:
      'Apply an inventory adjustment (INTAKE, RETURN, DAMAGE, REPAIR, or WRITE_OFF)',
    description:
      'All adjustments are transactional, row-lock the (SKU, warehouse) balance, ' +
      'validate the invariant totalQty = availableQty + reservedQty + unavailableQty, ' +
      'and append an immutable ledger row with before/after snapshots. ' +
      'Requires the SHIPPING.MANUAL_OVERRIDE privilege (Admin / Support Staff).',
  })
  @ApiResponse({
    status: 201,
    description: 'Adjustment applied and ledger row created.',
  })
  @ApiResponse({
    status: 400,
    description: 'Invalid operation, quantity, or reason.',
  })
  @ApiResponse({
    status: 403,
    description: 'Missing SHIPPING.MANUAL_OVERRIDE privilege.',
  })
  @ApiResponse({
    status: 409,
    description:
      'Adjustment would make a bucket negative, or concurrent update detected.',
  })
  adjust(@Body() dto: AdjustInventoryDto, @Req() req: AuthenticatedRequest) {
    return this.svc.adjust(dto, {
      userId: req.user.id,
      permissions: req.user.permissions,
    });
  }
}

/**
 * NEX-FUL-02 — read APIs for inventory balances and movement ledger.
 *
 * Scoped to Admin / Support Staff because raw inventory levels and movement
 * history are operational data, not customer-facing data. Sellers will read
 * their own stock through a future seller-scoped endpoint; buyers will never
 * read inventory directly.
 */
@ApiTags('Inventory')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PrivilegeGuard)
@RequirePrivileges('SHIPPING.MANUAL_OVERRIDE')
@Controller('inventory')
export class InventoryReadController {
  constructor(private readonly svc: InventoryService) {}

  @Get('warehouses')
  @ApiOperation({ summary: 'List active warehouses for inventory operations' })
  listWarehouses(@Query() query: ListWarehousesQueryDto) {
    return this.svc.listWarehouses(query.search);
  }

  @Get('balances')
  @ApiOperation({
    summary: 'List inventory balances (admin/support only)',
    description:
      'Paged read of (SKU, warehouse) balances. Filter by skuId, warehouseId, ' +
      'search (partial ILIKE match on sku_id), or hasReserved=true.',
  })
  listBalances(@Query() query: ListBalancesQueryDto) {
    return this.svc.listBalances(query);
  }

  @Get('skus/:skuId')
  @ApiOperation({
    summary:
      'Get the balance for one SKU at a specific warehouse (admin/support only)',
    description:
      'Returns the (total, available, reserved, unavailable) snapshot for the ' +
      'given SKU at warehouseId (required query parameter).',
  })
  @ApiResponse({
    status: 404,
    description: 'No balance exists for this SKU/warehouse.',
  })
  getBalance(
    @Param('skuId', new ParseUUIDPipe({ version: '4' })) skuId: string,
    @Query('warehouseId', new ParseUUIDPipe({ version: '4' }))
    warehouseId: string,
  ) {
    return this.svc.getBalance(skuId, warehouseId);
  }

  @Get('movements')
  @ApiOperation({
    summary:
      'List the immutable inventory movement ledger (admin/support only)',
    description:
      'Paged read of the append-only movement ledger, newest-first. ' +
      'Each row contains before_qty / after_qty snapshots and the actor/reason ' +
      'that produced it. Ledger rows cannot be edited or deleted.',
  })
  listMovements(@Query() query: ListMovementsQueryDto) {
    return this.svc.listMovements(query);
  }
}
