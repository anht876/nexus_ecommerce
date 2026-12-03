import { Test, TestingModule } from '@nestjs/testing';
import { AuctionServiceController } from './auction-service.controller.js';
import { AuctionServiceService } from './auction-service.service.js';
import { vi } from 'vitest';
import { JwtService } from '@nestjs/jwt';
import { JwtAuthGuard, OptionalJwtAuthGuard } from './jwt-auth.guard.js';
import { OptionalPrivilegeGuard, PrivilegeGuard } from './privilege.guard.js';
import { DepositService } from './deposit/deposit.service.js';

describe('AuctionServiceController', () => {
  let auctionServiceController: AuctionServiceController;
  const service = {
    create: vi.fn(),
    list: vi.fn(),
    get: vi.fn(),
    update: vi.fn(),
    cancel: vi.fn(),
    invite: vi.fn(),
    removeInvite: vi.fn(),
    placeBid: vi.fn(),
    listBids: vi.fn(),
    getDeposit: vi.fn(),
    placeDeposit: vi.fn(),
  };

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AuctionServiceController],
      providers: [
        { provide: AuctionServiceService, useValue: service },
        { provide: DepositService, useValue: service },
        { provide: JwtService, useValue: { verifyAsync: vi.fn() } },
      ],
    }).compile();

    auctionServiceController = app.get<AuctionServiceController>(
      AuctionServiceController,
    );
  });

  it('delegates create requests to the auction service', async () => {
    const body = {
      productId: 'p',
      startingPrice: '1',
      bidIncrement: '1',
      startAt: 'x',
      endAt: 'y',
    };
    await auctionServiceController.create(
      { user: { id: 'seller', permissions: [], roles: [] } } as never,
      body as never,
    );
    expect(service.create).toHaveBeenCalledWith(
      { id: 'seller', permissions: [], roles: [] },
      body,
    );
  });

  it('delegates bid requests with the idempotency key and authenticated actor', async () => {
    const actor = {
      id: 'bidder',
      permissions: ['AUCTION.BID'],
      roles: ['Buyer'],
    };
    const body = { amount: '115.00' };
    await auctionServiceController.placeBid(
      'auction-id',
      { user: actor } as never,
      body as never,
      'request-key',
    );
    expect(service.placeBid).toHaveBeenCalledWith(
      'auction-id',
      actor,
      '115.00',
      'request-key',
    );
  });

  it('delegates bid-history requests with pagination and authenticated actor', async () => {
    const actor = { id: 'viewer', permissions: ['AUCTION.VIEW'], roles: [] };
    const query = { page: '2', limit: '10' };
    await auctionServiceController.listBids(
      'auction-id',
      { user: actor } as never,
      query,
    );
    expect(service.listBids).toHaveBeenCalledWith('auction-id', actor, query);
  });

  it('delegates deposit reads and holds with the authenticated actor', async () => {
    const actor = { id: 'bidder', permissions: ['AUCTION.BID'], roles: [] };
    await auctionServiceController.getDeposit('auction-id', {
      user: actor,
    } as never);
    await auctionServiceController.placeDeposit(
      'auction-id',
      { user: actor } as never,
      'deposit-key',
    );
    expect(service.getDeposit).toHaveBeenCalledWith('auction-id', actor);
    expect(service.placeDeposit).toHaveBeenCalledWith(
      'auction-id',
      actor,
      'deposit-key',
    );
  });

  it('delegates list and detail requests', async () => {
    const actor = { id: 'viewer', permissions: [], roles: [] };
    const query = { status: 'ACTIVE' };
    await auctionServiceController.list(query, { user: actor } as never);
    await auctionServiceController.get('auction-id', { user: actor } as never);
    expect(service.list).toHaveBeenCalledWith(query, actor);
    expect(service.get).toHaveBeenCalledWith('auction-id', actor);
  });

  it('allows optional authentication for reads and keeps bidding protected', () => {
    const controllerPrototype = AuctionServiceController.prototype;
    const method = (name: string) =>
      Object.getOwnPropertyDescriptor(controllerPrototype, name)?.value;
    expect(Reflect.getMetadata('__guards__', method('get'))).toEqual([
      OptionalJwtAuthGuard,
      OptionalPrivilegeGuard,
    ]);
    expect(Reflect.getMetadata('__guards__', method('listBids'))).toEqual([
      OptionalJwtAuthGuard,
      OptionalPrivilegeGuard,
    ]);
    expect(Reflect.getMetadata('__guards__', method('placeBid'))).toEqual([
      JwtAuthGuard,
      PrivilegeGuard,
    ]);
  });

  it('delegates auction update, seller cancellation, and admin cancellation', async () => {
    const actor = { id: 'seller', permissions: [], roles: [] };
    const body = { startingPrice: '110.00' };
    await auctionServiceController.update(
      'auction-id',
      { user: actor } as never,
      body as never,
    );
    await auctionServiceController.cancel('auction-id', {
      user: actor,
    } as never);
    await auctionServiceController.adminCancel('auction-id', {
      user: actor,
    } as never);
    expect(service.update).toHaveBeenCalledWith('auction-id', actor, body);
    expect(service.cancel).toHaveBeenNthCalledWith(1, 'auction-id', actor);
    expect(service.cancel).toHaveBeenNthCalledWith(
      2,
      'auction-id',
      actor,
      true,
    );
  });

  it('delegates restricted-auction invitation changes', async () => {
    const actor = { id: 'seller', permissions: [], roles: [] };
    await auctionServiceController.invite(
      'auction-id',
      { user: actor } as never,
      { userIds: ['bidder'] } as never,
    );
    await auctionServiceController.removeInvite('auction-id', 'bidder', {
      user: actor,
    } as never);
    expect(service.invite).toHaveBeenCalledWith('auction-id', actor, [
      'bidder',
    ]);
    expect(service.removeInvite).toHaveBeenCalledWith(
      'auction-id',
      actor,
      'bidder',
    );
  });
});
