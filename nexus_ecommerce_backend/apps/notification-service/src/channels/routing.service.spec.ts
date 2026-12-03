import { describe, expect, it, vi } from 'vitest';
import type { EntityManager } from 'typeorm';
import type {
  CanSendQuery,
  PreferencesService,
} from '../preferences/preferences.service.js';
import { ChannelRoutingService } from './routing.service.js';

const USER_ID = 'aaaaaaaa-1111-4111-8111-111111111111';

function buildRouting(
  canSend: (query: CanSendQuery) => boolean | Promise<boolean>,
) {
  const canSendMock = vi.fn(canSend);
  const preferences = { canSend: canSendMock } as unknown as PreferencesService;
  return { routing: new ChannelRoutingService(preferences), canSendMock };
}

describe('ChannelRoutingService', () => {
  it('routes a mapped event across every allowed channel', async () => {
    const { routing, canSendMock } = buildRouting(() => true);

    await expect(
      routing.routeChannels({ userId: USER_ID, eventType: 'OrderCreated' }),
    ).resolves.toEqual(['EMAIL', 'PUSH']);

    // Mandatory transactional decision itself lives in canSend (NEB-74);
    // routing must query it per channel with the mapped type.
    expect(canSendMock).toHaveBeenCalledTimes(2);
    expect(canSendMock.mock.calls.map((call) => call[0])).toEqual([
      { userId: USER_ID, type: 'ORDER', channel: 'EMAIL' },
      { userId: USER_ID, type: 'ORDER', channel: 'PUSH' },
    ]);
  });

  it('drops channels the user opted out of (non-mandatory types)', async () => {
    const { routing } = buildRouting(
      (query) =>
        !(query.type === 'AUCTION_ACTIVITY' && query.channel === 'PUSH'),
    );

    // Outbid maps to AUCTION_ACTIVITY: push opted out, email allowed.
    await expect(
      routing.routeChannels({ userId: USER_ID, eventType: 'Outbid' }),
    ).resolves.toEqual(['EMAIL']);
  });

  it('routes mandatory transactional events even when the user opted out', async () => {
    // canSend returns true for mandatory types regardless of the stored
    // preference (policy verified in NEB-74 tests); routing must not
    // second-guess it.
    const { routing } = buildRouting((query) => query.type === 'PAYMENT');

    await expect(
      routing.routeChannels({ userId: USER_ID, eventType: 'OrderPaid' }),
    ).resolves.toEqual(['EMAIL', 'PUSH']);
  });

  it('returns no channels when a global channel switch is off', async () => {
    const { routing } = buildRouting(() => false);

    await expect(
      routing.routeChannels({ userId: USER_ID, eventType: 'OrderCreated' }),
    ).resolves.toEqual([]);
  });

  it.each([
    ['log-only event', 'BidPlaced'],
    ['system operational alert', 'SystemHealthCheckFailed'],
    ['unknown event', 'SomethingInvented'],
  ])(
    'routes %s (%s) to zero channels without touching preferences',
    async (_label, eventType) => {
      const { routing, canSendMock } = buildRouting(() => true);

      await expect(
        routing.routeChannels({ userId: USER_ID, eventType }),
      ).resolves.toEqual([]);
      expect(canSendMock).not.toHaveBeenCalled();
    },
  );

  it('passes the transaction manager through to canSend', async () => {
    const { routing, canSendMock } = buildRouting(() => true);
    const manager = {} as EntityManager;

    await routing.routeChannels(
      { userId: USER_ID, eventType: 'ShipmentDelivered' },
      manager,
    );

    for (const call of canSendMock.mock.calls) {
      expect(call[1]).toBe(manager);
    }
  });

  it('routeForType keys directly by notification type (NEB-73 entry point)', async () => {
    const { routing, canSendMock } = buildRouting(
      (query) => query.channel === 'PUSH',
    );

    await expect(
      routing.routeForType({ userId: USER_ID, type: 'SHIPPING' }),
    ).resolves.toEqual(['PUSH']);
    expect(canSendMock).toHaveBeenCalledTimes(2);
  });

  it('notificationTypeFor exposes the stable event mapping', () => {
    const { routing } = buildRouting(() => true);
    expect(routing.notificationTypeFor('AuctionWon')).toBe('AUCTION_WON');
    expect(routing.notificationTypeFor('AuctionPaymentTimeout')).toBe(
      'AUCTION_PAYMENT_TIMEOUT',
    );
    expect(routing.notificationTypeFor('UserRegistered')).toBeUndefined();
  });
});
