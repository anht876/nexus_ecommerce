import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { ExecutionContext } from '@nestjs/common';
import {
  InventoryController,
  InventoryReadController,
} from './inventory.controller.js';
import { InventoryService } from './inventory.service.js';
import { JwtAuthGuard } from '../common/jwt-auth.guard.js';
import { PrivilegeGuard } from '../common/privilege.guard.js';

const alwaysAllow = { canActivate: (_ctx: ExecutionContext) => true };

function makeActor() {
  return {
    user: {
      id: '00000000-0000-4000-8000-000000000099',
      email: 'admin@nexus.local',
      fullName: 'Admin',
      roles: ['ADMIN'],
      permissions: ['SHIPPING.MANUAL_OVERRIDE'],
      sessionId: 'session-1',
    },
  };
}

describe('InventoryController — NEX-FUL-02', () => {
  let controller: InventoryController;
  let svc: { adjust: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    svc = {
      adjust: vi.fn().mockResolvedValue({ balance: {}, movement: {} }),
    };
    const module: TestingModule = await Test.createTestingModule({
      controllers: [InventoryController],
      providers: [{ provide: InventoryService, useValue: svc }],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue(alwaysAllow)
      .overrideGuard(PrivilegeGuard)
      .useValue(alwaysAllow)
      .compile();
    controller = module.get(InventoryController);
  });

  it('delegates adjust() to the service with the resolved actor context', async () => {
    const req = makeActor();
    const dto = {
      skuId: '33333333-3333-4333-8333-333333333331',
      warehouseId: '00000000-0000-4000-8000-000000000001',
      operation: 'INTAKE' as const,
      quantity: 5,
      reason: 'Supplier delivery',
    };

    await controller.adjust(dto, req as any);

    expect(svc.adjust).toHaveBeenCalledWith(dto, {
      userId: '00000000-0000-4000-8000-000000000099',
      permissions: ['SHIPPING.MANUAL_OVERRIDE'],
    });
  });
});

describe('InventoryReadController — NEX-FUL-02', () => {
  let controller: InventoryReadController;
  let svc: {
    getBalance: ReturnType<typeof vi.fn>;
    listBalances: ReturnType<typeof vi.fn>;
    listMovements: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    svc = {
      getBalance: vi.fn().mockResolvedValue({ sku_id: 'sku-1' }),
      listBalances: vi.fn().mockResolvedValue({ items: [], pagination: {} }),
      listMovements: vi.fn().mockResolvedValue({ items: [], pagination: {} }),
    };
    const module: TestingModule = await Test.createTestingModule({
      controllers: [InventoryReadController],
      providers: [{ provide: InventoryService, useValue: svc }],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue(alwaysAllow)
      .overrideGuard(PrivilegeGuard)
      .useValue(alwaysAllow)
      .compile();
    controller = module.get(InventoryReadController);
  });

  it('listBalances() delegates to the service', async () => {
    await controller.listBalances({ page: 1, limit: 20 });
    expect(svc.listBalances).toHaveBeenCalledWith({ page: 1, limit: 20 });
  });

  it('getBalance() delegates with skuId and warehouseId', async () => {
    await controller.getBalance(
      '33333333-3333-4333-8333-333333333331',
      '00000000-0000-4000-8000-000000000001',
    );
    expect(svc.getBalance).toHaveBeenCalledWith(
      '33333333-3333-4333-8333-333333333331',
      '00000000-0000-4000-8000-000000000001',
    );
  });

  it('listMovements() delegates to the service', async () => {
    await controller.listMovements({
      page: 1,
      limit: 20,
      movementType: 'INTAKE',
    });
    expect(svc.listMovements).toHaveBeenCalledWith({
      page: 1,
      limit: 20,
      movementType: 'INTAKE',
    });
  });
});
