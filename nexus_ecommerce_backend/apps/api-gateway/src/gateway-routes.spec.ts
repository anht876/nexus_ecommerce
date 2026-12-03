import { randomUUID } from 'node:crypto';
import { ApiGatewayService } from './api-gateway.service.js';
import { GatewayConfigService } from './gateway-config.service.js';
import { GATEWAY_ROUTE_POLICIES } from './gateway-routes.js';
import {
  addGatewayProxyOperations,
  getGatewayRouteCatalog,
  regexToOpenApiPaths,
} from './gateway-openapi.js';

const TEST_USER_ID = randomUUID();
const TEST_ORDER_ID = randomUUID();

function policyFor(service: string, method: string, path: string) {
  return GATEWAY_ROUTE_POLICIES.find(
    (policy) =>
      policy.service === service &&
      policy.method === method &&
      policy.path.test(path),
  );
}

describe('Nexus Gateway authorization policies', () => {
  it('publishes Chat under the canonical /api/v1/chat namespace and marks controller routes implemented', () => {
    expect(getGatewayRouteCatalog()).toContainEqual(
      expect.objectContaining({
        method: 'POST',
        path: '/api/v1/chat/conversations',
        upstreamService: 'chat',
        upstreamSourceStatus: 'implemented',
        requiredRoles: ['BUYER', 'SELLER'],
      }),
    );
    expect(getGatewayRouteCatalog()).toContainEqual(
      expect.objectContaining({
        method: 'POST',
        path: '/api/v1/chat/conversations/{id}/messages',
        upstreamService: 'chat',
        upstreamSourceStatus: 'implemented',
      }),
    );
    for (const [method, path] of [
      ['POST', '/api/v1/chat/conversations/{id}/messages/attachments'],
      [
        'GET',
        '/api/v1/chat/conversations/{id}/messages/{id2}/attachments/{id3}',
      ],
      ['GET', '/api/v1/chat/conversations/{id}/presence'],
      ['POST', '/api/v1/chat/conversations/{id}/products'],
      ['POST', '/api/v1/chat/conversations/{id}/calls'],
      ['POST', '/api/v1/chat/conversations/{id}/calls/{id2}/signal'],
    ]) {
      expect(getGatewayRouteCatalog()).toContainEqual(
        expect.objectContaining({
          method,
          path,
          upstreamService: 'chat',
          upstreamSourceStatus: 'implemented',
          requiredRoles: ['BUYER', 'SELLER'],
        }),
      );
    }
  });

  it('exposes seller report downloads only with SELLER role and keeps ingestion private', () => {
    const privateDownload = policyFor(
      'reporting',
      'GET',
      '/seller/reports/exports/test-id/download',
    );
    expect(privateDownload).toMatchObject({ roles: ['SELLER'] });
    expect(privateDownload?.anonymous).not.toBe(true);
    expect(getGatewayRouteCatalog()).toContainEqual(
      expect.objectContaining({
        method: 'GET',
        path: '/api/v1/seller/reports/exports/{id}/download',
        upstreamService: 'reporting',
        upstreamSourceStatus: 'implemented',
        requiredRoles: ['SELLER'],
      }),
    );
    for (const path of [
      '/reports/consumer/rebuild',
      '/reports/consumer/restart',
      '/reports/events/ingest',
      '/reports/events/batch',
    ]) {
      expect(policyFor('reporting', 'POST', path)).toBeUndefined();
    }
  });

  it('contains no duplicate service/method/pattern policies', () => {
    const keys = GATEWAY_ROUTE_POLICIES.map((policy) =>
      [policy.service, policy.method, policy.path.source].join('|'),
    );
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('allows only the documented Identity auth lifecycle routes anonymously', () => {
    for (const route of [
      '/auth/register',
      '/auth/login',
      '/auth/refresh',
      '/auth/forgot-password',
      '/auth/reset-password',
    ]) {
      expect(policyFor('identity', 'POST', route)?.anonymous).toBe(true);
    }
    expect(policyFor('identity', 'GET', '/me')).toMatchObject({
      permissions: ['PROFILE.VIEW'],
    });
    expect(policyFor('chat', 'GET', '/conversations')?.roles).toEqual([
      'BUYER',
      'SELLER',
    ]);
    expect(policyFor('chat', 'POST', '/conversations')?.anonymous).not.toBe(
      true,
    );
    expect(
      policyFor('chat', 'POST', '/conversations/123/messages/attachments')
        ?.roles,
    ).toEqual(['BUYER', 'SELLER']);
    expect(
      policyFor('chat', 'POST', '/conversations/123/calls/456/signal')?.roles,
    ).toEqual(['BUYER', 'SELLER']);
    expect(policyFor('identity', 'POST', '/auth/logout')).toMatchObject({
      permissions: ['AUTH.LOGOUT'],
    });
  });

  it('has an authorization policy for every currently exposed controller route family', () => {
    const routes: Array<[string, string, string]> = [
      // Identity
      ['identity', 'POST', '/auth/register'],
      ['identity', 'POST', '/auth/login'],
      ['identity', 'POST', '/auth/refresh'],
      ['identity', 'POST', '/auth/logout'],
      ['identity', 'POST', '/auth/forgot-password'],
      ['identity', 'POST', '/auth/reset-password'],
      ['identity', 'GET', '/me'],
      ['identity', 'PATCH', '/me'],
      ['identity', 'GET', '/me/addresses'],
      ['identity', 'POST', '/me/addresses'],
      ['identity', 'PATCH', '/me/addresses/:addressId'],
      ['identity', 'DELETE', '/me/addresses/:addressId'],
      ['identity', 'PATCH', '/me/password'],
      ['identity', 'GET', '/me/sessions'],
      ['identity', 'DELETE', '/me/sessions/:sessionId'],
      ['identity', 'GET', '/me/active-mode'],
      ['identity', 'PATCH', '/me/active-mode'],
      ['identity', 'POST', '/me/seller-upgrade-requests'],
      ['identity', 'GET', '/me/seller-upgrade-requests'],
      ['identity', 'POST', '/me/seller-upgrade-requests/:requestId/cancel'],
      ['identity', 'GET', '/admin/users'],
      ['identity', 'POST', '/admin/users'],
      ['identity', 'GET', '/admin/users/:id'],
      ['identity', 'PATCH', '/admin/users/:id'],
      ['identity', 'PATCH', '/admin/users/:id/update'],
      ['identity', 'DELETE', '/admin/users/:id'],
      ['identity', 'PATCH', '/admin/users/:id/password'],
      ['identity', 'PUT', '/admin/users/:id/roles'],
      ['identity', 'GET', '/admin/roles'],
      ['identity', 'POST', '/admin/roles'],
      ['identity', 'GET', '/admin/roles/:id'],
      ['identity', 'PATCH', '/admin/roles/:id'],
      ['identity', 'DELETE', '/admin/roles/:id'],
      ['identity', 'GET', '/admin/privileges'],
      ['identity', 'GET', '/admin/system/configs'],
      ['identity', 'PATCH', '/admin/system/configs/:key'],
      ['identity', 'GET', '/admin/audit-logs'],
      ['identity', 'GET', '/admin/system/health'],
      ['identity', 'GET', '/admin/seller-upgrade-requests'],
      ['identity', 'GET', '/admin/seller-upgrade-requests/:id'],
      ['identity', 'POST', '/admin/seller-upgrade-requests/:id/approve'],
      ['identity', 'POST', '/admin/seller-upgrade-requests/:id/reject'],
      ['identity', 'GET', '/users/:id/reputation'],
      ['identity', 'GET', '/users/:id/reputation/eligibility'],
      ['identity', 'GET', '/users/:id/reputation/history'],
      ['identity', 'GET', '/users/:id/reputation/badges'],
      ['identity', 'GET', '/users/:id/reputation/privileges'],
      ['identity', 'GET', '/users/:id/ratings'],
      [
        'identity',
        'POST',
        '/transactions/:transactionType/:transactionId/ratings',
      ],
      ['identity', 'GET', '/admin/users/:id/reputation'],
      ['identity', 'GET', '/admin/users/:id/penalties'],
      ['identity', 'POST', '/admin/users/:id/penalties'],
      ['identity', 'POST', '/admin/users/:id/reputation-adjustments'],
      ['identity', 'POST', '/admin/ratings/:ratingId/disputes'],
      ['identity', 'POST', '/admin/reputation-disputes/:disputeId/resolve'],
      // Catalog
      ['catalog', 'GET', '/products'],
      ['catalog', 'GET', '/products/mine'],
      ['catalog', 'GET', '/products/:id'],
      ['catalog', 'POST', '/products'],
      ['catalog', 'PATCH', '/products/:id'],
      ['catalog', 'POST', '/products/:id/status'],
      ['catalog', 'DELETE', '/products/:id'],
      ['catalog', 'POST', '/products/:id/images/upload'],
      ['catalog', 'POST', '/products/:id/images'],
      ['catalog', 'PATCH', '/products/:id/images/:imageId'],
      ['catalog', 'DELETE', '/products/:id/images/:imageId'],
      ['catalog', 'POST', '/products/:id/skus'],
      ['catalog', 'PATCH', '/products/:id/skus/:skuId'],
      ['catalog', 'DELETE', '/products/:id/skus/:skuId'],
      ['catalog', 'GET', '/categories'],
      ['catalog', 'GET', '/categories/:id'],
      ['catalog', 'POST', '/categories'],
      ['catalog', 'PATCH', '/categories/:id'],
      ['catalog', 'DELETE', '/categories/:id'],
      ['catalog', 'GET', '/search/products'],
      ['catalog', 'GET', '/discovery/products'],
      ['catalog', 'POST', '/skus/verify'],
      ['catalog', 'GET', '/skus/lookup'],
      // Commerce
      ['commerce', 'GET', '/health'],
      ['commerce', 'GET', '/me/wallet'],
      ['commerce', 'POST', '/wallet/top-up-intents'],
      ['commerce', 'GET', '/cart'],
      ['commerce', 'POST', '/cart/items'],
      ['commerce', 'PATCH', '/cart/items/:skuId'],
      ['commerce', 'DELETE', '/cart/items/:skuId'],
      ['commerce', 'POST', '/cart/merge'],
      ['commerce', 'GET', '/checkout/:id'],
      ['commerce', 'POST', '/checkout/:id/confirm'],
      ['commerce', 'POST', '/checkout/quote'],
      ['commerce', 'POST', '/checkout/:id/cancel'],
      ['commerce', 'POST', '/auction-orders/:auctionId/address'],
      ['commerce', 'GET', '/seller/orders'],
      ['commerce', 'GET', '/seller/dashboard/summary'],
      ['commerce', 'GET', '/seller/orders/statistics'],
      ['commerce', 'GET', '/seller/dashboard/sales'],
      ['commerce', 'GET', '/seller/dashboard/orders'],
      ['commerce', 'GET', '/seller/dashboard/recent-orders'],
      ['commerce', 'GET', '/seller/dashboard/top-products'],
      ['commerce', 'GET', '/seller/dashboard/low-stock'],
      ['commerce', 'GET', '/seller/inventory'],
      ['commerce', 'GET', '/seller/orders/:orderId'],
      ['commerce', 'GET', '/seller/orders/:orderId/payment'],
      ['commerce', 'GET', '/seller/orders/:orderId/invoices'],
      ['commerce', 'POST', '/orders/:orderId/invoices'],
      ['commerce', 'GET', '/orders/:orderId/invoices'],
      ['commerce', 'GET', '/invoices/:id'],
      ['commerce', 'POST', '/invoices/:id/retry'],
      ['commerce', 'GET', '/invoices/:id/download'],
      ['commerce', 'GET', '/orders'],
      ['commerce', 'GET', '/orders/:orderId'],
      ['commerce', 'GET', '/orders/:orderId/status-history'],
      ['commerce', 'GET', '/orders/:orderId/payment-status'],
      ['commerce', 'POST', '/orders/:orderId/payment-intents'],
      ['commerce', 'GET', '/payments/:orderCode'],
      ['commerce', 'POST', '/payments/:orderCode/cancel'],
      ['commerce', 'POST', '/payments/:paymentId/mock/complete'],
      ['commerce', 'POST', '/orders/:orderId/cancel'],
      ['commerce', 'POST', '/orders/:orderId/refunds'],
      ['fulfillment', 'GET', '/shipments'],
      ['fulfillment', 'GET', '/shipments/:shipmentId'],
      ['fulfillment', 'GET', '/shipments/:shipmentId/events'],
      ['fulfillment', 'POST', '/shipments'],
      ['fulfillment', 'POST', '/shipments/:shipmentId/status'],
      ['fulfillment', 'POST', '/shipping/quotes'],
      ['commerce', 'POST', '/payments/webhooks/:provider'],
      ['commerce', 'GET', '/payments/vnpay/return'],
      ['commerce', 'GET', '/payments/vnpay/ipn'],
      ['commerce', 'POST', '/promotions'],
      ['commerce', 'GET', '/promotions'],
      ['commerce', 'GET', '/promotions/:id'],
      ['commerce', 'PATCH', '/promotions/:id'],
      ['commerce', 'DELETE', '/promotions/:id'],
      ['commerce', 'GET', '/vouchers'],
      // Auction
      ['auction', 'GET', '/auctions'],
      ['auction', 'POST', '/auctions'],
      ['auction', 'GET', '/auctions/:id'],
      ['auction', 'PUT', '/auctions/:id'],
      ['auction', 'GET', '/auctions/:id/bids'],
      ['auction', 'POST', '/auctions/:id/bids'],
      ['auction', 'GET', '/auctions/:id/deposit'],
      ['auction', 'POST', '/auctions/:id/deposit'],
      ['auction', 'POST', '/auctions/:id/cancel'],
      ['auction', 'POST', '/auctions/:id/admin-cancel'],
      ['auction', 'POST', '/auctions/:id/invitations'],
      ['auction', 'POST', '/auctions/:id/invitations/:userId/remove'],
      // Fulfillment
      ['fulfillment', 'POST', '/admin/inventory/adjustments'],
      ['fulfillment', 'GET', '/inventory/warehouses'],
      ['fulfillment', 'GET', '/inventory/balances'],
      ['fulfillment', 'GET', '/inventory/skus/:skuId'],
      ['fulfillment', 'GET', '/inventory/movements'],
      // Chat
      ['chat', 'GET', '/conversations/unread-count'],
      ['chat', 'GET', '/conversations'],
      ['chat', 'POST', '/conversations'],
      ['chat', 'GET', '/conversations/:conversationId'],
      ['chat', 'GET', '/conversations/:conversationId/messages'],
      ['chat', 'POST', '/conversations/:conversationId/messages'],
      ['chat', 'GET', '/conversations/:conversationId/presence'],
      ['chat', 'POST', '/conversations/:conversationId/messages/attachments'],
      [
        'chat',
        'GET',
        '/conversations/:conversationId/messages/:messageId/attachments/:attachmentId',
      ],
      ['chat', 'POST', '/conversations/:conversationId/products'],
      ['chat', 'GET', '/conversations/:conversationId/calls/ice-servers'],
      ['chat', 'POST', '/conversations/:conversationId/calls'],
      ['chat', 'GET', '/conversations/:conversationId/calls/:callId'],
      ['chat', 'POST', '/conversations/:conversationId/calls/:callId/accept'],
      ['chat', 'POST', '/conversations/:conversationId/calls/:callId/decline'],
      ['chat', 'POST', '/conversations/:conversationId/calls/:callId/cancel'],
      ['chat', 'POST', '/conversations/:conversationId/calls/:callId/end'],
      ['chat', 'POST', '/conversations/:conversationId/calls/:callId/signal'],
      ['chat', 'POST', '/conversations/:conversationId/read'],
      ['chat', 'POST', '/conversations/:conversationId/archive'],
      ['chat', 'DELETE', '/conversations/:conversationId/archive'],
      ['chat', 'POST', '/conversations/:conversationId/close'],
      ['chat', 'POST', '/conversations/:conversationId/reopen'],
      ['chat', 'POST', '/conversations/:conversationId/block'],
      ['chat', 'DELETE', '/conversations/:conversationId/block'],
      ['chat', 'PATCH', '/conversations/:conversationId/messages/:messageId'],
      ['chat', 'DELETE', '/conversations/:conversationId/messages/:messageId'],
      // Notification
      ['notification', 'GET', '/notification-preferences'],
      ['notification', 'PUT', '/notification-preferences'],
      ['notification', 'GET', '/notifications'],
      ['notification', 'GET', '/notifications/unread-count'],
      ['notification', 'POST', '/notifications/:id/read'],
      ['notification', 'POST', '/notifications/read-all'],
      ['notification', 'GET', '/event-logs'],
      ['notification', 'GET', '/event-logs/:id'],
      ['notification', 'POST', '/device-tokens'],
      ['notification', 'DELETE', '/device-tokens/:id'],
      ['notification', 'POST', '/webhooks/sendgrid'],
      ['notification', 'GET', '/broker/health'],
      ['notification', 'GET', '/broker/metrics'],
      // Reporting
      ['reporting', 'GET', '/admin/reports/overview'],
      ['reporting', 'GET', '/admin/reports/daily'],
      ['reporting', 'GET', '/admin/reports/events'],
      ['reporting', 'GET', '/reports/kpis'],
      ['reporting', 'GET', '/reports/freshness'],
      ['reporting', 'POST', '/reports/exports'],
      ['reporting', 'GET', '/reports/exports'],
      ['reporting', 'GET', '/reports/exports/:id'],
      ['reporting', 'GET', '/reports/exports/:id/download'],
      ['reporting', 'GET', '/seller/reports/summary'],
      ['reporting', 'GET', '/seller/reports/sales'],
      ['reporting', 'GET', '/seller/reports/orders'],
      ['reporting', 'GET', '/seller/reports/top-products'],
      ['reporting', 'GET', '/seller/reports/inventory'],
      ['reporting', 'GET', '/seller/reports/auctions'],
      ['reporting', 'POST', '/seller/reports/exports'],
      ['reporting', 'GET', '/seller/reports/exports/:id'],
    ];

    for (const [service, method, path] of routes) {
      expect(
        policyFor(service, method, path),
        `${service} ${method} ${path}`,
      ).toBeDefined();
    }
  });

  it('maps business endpoints to existing SRS privilege codes', () => {
    expect(
      policyFor('identity', 'PATCH', `/admin/users/${TEST_USER_ID}/update`)
        ?.permissions,
    ).toEqual(['USER.UPDATE']);
    expect(policyFor('commerce', 'POST', '/cart/items')?.permissions).toContain(
      'CART.UPDATE',
    );
    expect(policyFor('commerce', 'POST', '/cart/items')?.optionalAuth).toBe(
      true,
    );
    expect(policyFor('commerce', 'GET', '/cart')?.permissions).toEqual([
      'CART.VIEW',
      'CART.CREATE',
    ]);
    expect(policyFor('commerce', 'GET', '/health')?.anonymous).toBe(true);
    expect(
      policyFor('auction', 'POST', `/auctions/${TEST_ORDER_ID}/bids`)
        ?.permissions,
    ).toContain('AUCTION.BID');
    expect(policyFor('commerce', 'GET', '/promotions')?.permissions).toContain(
      'PROMOTION.MANAGE',
    );
    expect(policyFor('commerce', 'GET', '/vouchers')?.anonymous).toBe(true);
    expect(
      policyFor('commerce', 'GET', `/orders/${TEST_ORDER_ID}/payment-status`)
        ?.permissions,
    ).toEqual(['ORDER.VIEW']);
    expect(
      policyFor('commerce', 'POST', `/payments/${TEST_ORDER_ID}/mock/complete`)
        ?.permissions,
    ).toEqual(['ORDER.VIEW']);
    expect(
      policyFor('commerce', 'GET', `/invoices/${TEST_ORDER_ID}/download`),
    ).toMatchObject({
      permissions: ['ORDER.VIEW'],
      optionalAuth: true,
    });
    expect(
      policyFor('reporting', 'GET', '/reports/kpis')?.permissions,
    ).toContain('REPORT.VIEW');
    expect(policyFor('catalog', 'GET', '/products')?.anonymous).toBe(true);
    const sellerProductListPolicy = policyFor(
      'catalog',
      'GET',
      '/products/mine',
    );
    expect(sellerProductListPolicy?.permissions).toEqual(['PRODUCT.LIST']);
    expect(sellerProductListPolicy?.anonymous).not.toBe(true);
    expect(policyFor('catalog', 'GET', '/search/products')?.anonymous).toBe(
      true,
    );
    expect(policyFor('catalog', 'GET', '/discovery/products')?.anonymous).toBe(
      true,
    );
    expect(policyFor('auction', 'GET', '/auctions')?.anonymous).toBe(true);
    expect(policyFor('auction', 'POST', '/auctions')?.permissions).toEqual([
      'AUCTION.CREATE',
    ]);
    expect(
      policyFor('auction', 'GET', `/auctions/${TEST_ORDER_ID}`),
    ).toMatchObject({ permissions: ['AUCTION.VIEW'], optionalAuth: true });
    expect(
      policyFor('auction', 'POST', `/auctions/${TEST_ORDER_ID}/bids`)
        ?.permissions,
    ).toEqual(['AUCTION.BID']);
    expect(
      policyFor('auction', 'GET', `/auctions/${TEST_ORDER_ID}/deposit`)
        ?.permissions,
    ).toEqual(['AUCTION.BID']);
    expect(
      policyFor('auction', 'POST', `/auctions/${TEST_ORDER_ID}/deposit`)
        ?.permissions,
    ).toEqual(['AUCTION.BID']);
    expect(
      policyFor('auction', 'GET', `/auctions/${TEST_ORDER_ID}/bids`),
    ).toMatchObject({ permissions: ['AUCTION.VIEW'], optionalAuth: true });
    expect(
      policyFor('auction', 'PUT', `/auctions/${TEST_ORDER_ID}`)?.permissions,
    ).toEqual(['AUCTION.UPDATE']);
    expect(
      policyFor('auction', 'POST', `/auctions/${TEST_ORDER_ID}/cancel`)
        ?.permissions,
    ).toEqual(['AUCTION.CANCEL']);
    expect(
      policyFor('auction', 'POST', `/auctions/${TEST_ORDER_ID}/admin-cancel`)
        ?.permissions,
    ).toEqual(['AUCTION.ADMIN_CANCEL']);
    expect(
      policyFor('auction', 'POST', `/auctions/${TEST_ORDER_ID}/invitations`)
        ?.permissions,
    ).toEqual(['AUCTION.UPDATE']);
    expect(
      policyFor(
        'auction',
        'POST',
        `/auctions/${TEST_ORDER_ID}/invitations/${TEST_USER_ID}/remove`,
      )?.permissions,
    ).toEqual(['AUCTION.UPDATE']);
    expect(policyFor('fulfillment', 'GET', '/shipments')).toMatchObject({
      permissions: ['SHIPPING.VIEW_SHIPMENT'],
    });
    expect(policyFor('fulfillment', 'POST', '/shipments')).toMatchObject({
      permissions: ['SHIPPING.CREATE_SHIPMENT'],
      roles: ['ADMIN', 'SUPPORT_STAFF'],
    });
    expect(
      policyFor('fulfillment', 'POST', `/shipments/${TEST_ORDER_ID}/status`),
    ).toMatchObject({
      permissions: ['SHIPPING.UPDATE_STATUS'],
      roles: ['ADMIN', 'SUPPORT_STAFF'],
    });
    expect(
      policyFor('notification', 'GET', '/notifications')?.permissions,
    ).toEqual(['NOTIFICATION.VIEW']);
    expect(
      policyFor('notification', 'GET', '/notifications/unread-count')
        ?.permissions,
    ).toEqual(['NOTIFICATION.VIEW']);
    expect(
      policyFor('notification', 'POST', `/notifications/${TEST_ORDER_ID}/read`)
        ?.permissions,
    ).toEqual(['NOTIFICATION.VIEW']);
    expect(
      policyFor('notification', 'POST', '/notifications/read-all')?.permissions,
    ).toEqual(['NOTIFICATION.VIEW']);
    expect(
      policyFor('notification', 'POST', '/webhooks/sendgrid')?.anonymous,
    ).toBe(true);
    expect(
      policyFor('notification', 'GET', '/broker/health')?.permissions,
    ).toEqual(['SYSTEM.HEALTH.VIEW']);
    expect(
      policyFor('notification', 'GET', '/broker/metrics')?.permissions,
    ).toEqual(['SYSTEM.HEALTH.VIEW']);
    expect(
      policyFor(
        'catalog',
        'PATCH',
        `/products/${TEST_ORDER_ID}/images/${TEST_USER_ID}`,
      )?.permissions,
    ).toEqual(['PRODUCT.UPDATE']);
    expect(
      policyFor(
        'catalog',
        'PATCH',
        `/products/${TEST_ORDER_ID}/skus/${TEST_USER_ID}`,
      )?.permissions,
    ).toEqual(['PRODUCT.UPDATE']);
    expect(
      policyFor('fulfillment', 'POST', '/admin/inventory/adjustments')
        ?.permissions,
    ).toEqual(['SHIPPING.MANUAL_OVERRIDE']);
    expect(
      policyFor('fulfillment', 'GET', '/inventory/balances')?.permissions,
    ).toEqual(['SHIPPING.MANUAL_OVERRIDE']);
    expect(
      policyFor('notification', 'GET', '/notification-preferences')
        ?.permissions,
    ).toEqual(['NOTIFICATION.MANAGE_PREFERENCE']);
    expect(
      policyFor('notification', 'PUT', '/notification-preferences')
        ?.permissions,
    ).toEqual(['NOTIFICATION.MANAGE_PREFERENCE']);
    expect(
      policyFor('notification', 'GET', '/event-logs/:id')?.permissions,
    ).toEqual(['EVENT_LOG.VIEW_DETAIL']);
    expect(
      policyFor('notification', 'POST', '/device-tokens')?.permissions,
    ).toEqual(['NOTIFICATION.MANAGE_PREFERENCE']);
    expect(
      policyFor('commerce', 'GET', '/seller/orders/statistics')?.roles,
    ).toEqual(['SELLER']);
    expect(policyFor('commerce', 'GET', '/seller/inventory')?.roles).toEqual([
      'SELLER',
    ]);
    expect(
      policyFor('commerce', 'GET', `/seller/orders/${TEST_ORDER_ID}`)?.roles,
    ).toEqual(['SELLER']);
    expect(
      policyFor('reporting', 'GET', '/seller/reports/summary')?.roles,
    ).toEqual(['SELLER']);
    expect(
      policyFor('reporting', 'POST', '/seller/reports/exports')?.roles,
    ).toEqual(['SELLER']);
  });

  it('resolves the canonical direct /promotions namespace to Commerce', () => {
    const gateway = new ApiGatewayService({} as never, {} as never);
    const resolver = gateway as unknown as {
      resolveExternalRoute(
        path: string,
        method: string,
      ): { service: string; logicalPath: string };
    };
    expect(
      resolver.resolveExternalRoute('/api/v1/promotions', 'GET'),
    ).toMatchObject({
      service: 'commerce',
      logicalPath: '/promotions',
    });
  });

  it('resolves wallet endpoints to Commerce rather than Identity', () => {
    const gateway = new ApiGatewayService({} as never, {} as never);
    const resolver = gateway as unknown as {
      resolveExternalRoute(
        path: string,
        method: string,
      ): { service: string; logicalPath: string };
    };

    expect(
      resolver.resolveExternalRoute('/api/v1/me/wallet', 'GET'),
    ).toMatchObject({
      service: 'commerce',
      logicalPath: '/me/wallet',
    });
    expect(
      resolver.resolveExternalRoute('/api/v1/wallet/top-up-intents', 'POST'),
    ).toMatchObject({
      service: 'commerce',
      logicalPath: '/wallet/top-up-intents',
    });
  });

  it('resolves canonical /vouchers to the public Commerce endpoint', () => {
    const gateway = new ApiGatewayService({} as never, {} as never);
    const resolver = gateway as unknown as {
      resolveExternalRoute(
        path: string,
        method: string,
      ): { service: string; logicalPath: string };
    };
    expect(
      resolver.resolveExternalRoute('/api/v1/vouchers', 'GET'),
    ).toMatchObject({
      service: 'commerce',
      logicalPath: '/vouchers',
    });
  });

  it('resolves PayOS orderCode path parameters as strings for the current Commerce payment-link endpoints', () => {
    const gateway = new ApiGatewayService({} as never, {} as never);
    const resolver = gateway as unknown as {
      resolveExternalRoute(
        path: string,
        method: string,
      ): {
        service: string;
        logicalPath: string;
        policy: { permissions?: string[] };
      };
    };

    expect(
      resolver.resolveExternalRoute('/api/v1/payments/20261122000123', 'GET'),
    ).toMatchObject({
      service: 'commerce',
      logicalPath: '/payments/20261122000123',
      policy: { permissions: ['ORDER.VIEW'] },
    });

    expect(
      resolver.resolveExternalRoute(
        '/api/v1/payments/20261122000123/cancel',
        'POST',
      ),
    ).toMatchObject({
      service: 'commerce',
      logicalPath: '/payments/20261122000123/cancel',
      policy: { permissions: ['ORDER.VIEW'] },
    });
  });

  it('routes the overlapping /admin/inventory namespace to Fulfillment, not Identity', () => {
    const gateway = new ApiGatewayService({} as never, {} as never);
    const resolver = gateway as unknown as {
      resolveExternalRoute(
        path: string,
        method: string,
      ): { service: string; logicalPath: string };
    };
    expect(
      resolver.resolveExternalRoute(
        '/api/v1/admin/inventory/adjustments',
        'POST',
      ),
    ).toMatchObject({
      service: 'fulfillment',
      logicalPath: '/admin/inventory/adjustments',
    });
  });

  it('resolves canonical direct namespaces and routes /admin/reports to Reporting, not Identity', () => {
    const gateway = new ApiGatewayService({} as never, {} as never);
    const resolver = gateway as unknown as {
      resolveExternalRoute(
        path: string,
        method: string,
      ): { service: string; logicalPath: string };
    };
    expect(
      resolver.resolveExternalRoute('/api/v1/search/products', 'GET'),
    ).toMatchObject({
      service: 'catalog',
      logicalPath: '/search/products',
    });
    expect(
      resolver.resolveExternalRoute('/api/v1/discovery/products', 'GET'),
    ).toMatchObject({
      service: 'catalog',
      logicalPath: '/discovery/products',
    });
    expect(
      resolver.resolveExternalRoute('/api/v1/products/mine', 'GET'),
    ).toMatchObject({
      service: 'catalog',
      logicalPath: '/products/mine',
    });
    expect(
      resolver.resolveExternalRoute('/api/v1/seller/orders/statistics', 'GET'),
    ).toMatchObject({
      service: 'commerce',
      logicalPath: '/seller/orders/statistics',
    });
    expect(
      resolver.resolveExternalRoute('/api/v1/seller/reports/summary', 'GET'),
    ).toMatchObject({
      service: 'reporting',
      logicalPath: '/seller/reports/summary',
    });
    expect(
      resolver.resolveExternalRoute('/api/v1/device-tokens', 'POST'),
    ).toMatchObject({
      service: 'notification',
      logicalPath: '/device-tokens',
    });
    expect(
      resolver.resolveExternalRoute('/api/v1/broker/health', 'GET'),
    ).toMatchObject({
      service: 'notification',
      logicalPath: '/broker/health',
      policy: { permissions: ['SYSTEM.HEALTH.VIEW'] },
    });
    expect(
      resolver.resolveExternalRoute('/api/v1/broker/metrics', 'GET'),
    ).toMatchObject({
      service: 'notification',
      logicalPath: '/broker/metrics',
      policy: { permissions: ['SYSTEM.HEALTH.VIEW'] },
    });
    expect(
      resolver.resolveExternalRoute('/api/v1/admin/reports/overview', 'GET'),
    ).toMatchObject({
      service: 'reporting',
      logicalPath: '/admin/reports/overview',
    });
    expect(
      resolver.resolveExternalRoute('/api/v1/auctions', 'GET'),
    ).toMatchObject({
      service: 'auction',
      logicalPath: '/auctions',
    });
    expect(
      resolver.resolveExternalRoute('/api/v1/auctions/auction-id/bids', 'POST'),
    ).toMatchObject({
      service: 'auction',
      logicalPath: '/auctions/auction-id/bids',
    });
    expect(
      resolver.resolveExternalRoute('/api/v1/health', 'GET'),
    ).toMatchObject({
      service: 'commerce',
      logicalPath: '/health',
    });
  });

  it('rejects the obsolete /auctions-service alias while retaining canonical and singular compatibility routes', () => {
    const gateway = new ApiGatewayService({} as never, {} as never);
    const resolver = gateway as unknown as {
      resolveExternalRoute(path: string, method: string): unknown;
    };
    expect(
      resolver.resolveExternalRoute('/api/v1/auctions', 'GET'),
    ).toBeDefined();
    expect(
      resolver.resolveExternalRoute('/api/v1/auction/auctions', 'GET'),
    ).toBeDefined();
    expect(() =>
      resolver.resolveExternalRoute('/api/v1/auctions-service/auctions', 'GET'),
    ).toThrow();
  });

  it('does not resolve stale namespaces or unauthenticated Reporting ingest/consumer operations', () => {
    const gateway = new ApiGatewayService({} as never, {} as never);
    const resolver = gateway as unknown as {
      resolveExternalRoute(path: string, method: string): unknown;
    };

    for (const path of ['/warehouses', '/analytics']) {
      expect(() =>
        resolver.resolveExternalRoute(`/api/v1${path}`, 'GET'),
      ).toThrow();
    }

    for (const [method, path] of [
      ['POST', '/reports/events/ingest'],
      ['POST', '/reports/events/batch'],
      ['POST', '/reports/consumer/consume'],
      ['POST', '/reports/consumer/consume-batch'],
      ['GET', '/reports/consumer/offsets'],
      ['POST', '/reports/consumer/restart'],
      ['POST', '/reports/consumer/rebuild'],
    ] as const) {
      expect(() =>
        resolver.resolveExternalRoute(`/api/v1${path}`, method),
      ).toThrow();
    }
  });

  it('generates usable OpenAPI paths from the explicit Gateway policies', () => {
    expect(regexToOpenApiPaths(/^\/auth\/(register|login|refresh)$/)).toEqual([
      '/auth/login',
      '/auth/refresh',
      '/auth/register',
    ]);
    expect(regexToOpenApiPaths(/^\/admin\/users\/[^/]+$/)).toEqual([
      '/admin/users/{id}',
    ]);
    expect(regexToOpenApiPaths(/^\/admin\/users\/[^/]+\/update$/)).toEqual([
      '/admin/users/{id}/update',
    ]);
    expect(regexToOpenApiPaths(/^\/payments\/webhooks\/[^/]+$/)).toEqual([
      '/payments/webhooks/{provider}',
    ]);
    expect(
      getGatewayRouteCatalog().some(
        (route) =>
          route.path === '/api/v1/auth/login' && route.method === 'POST',
      ),
    ).toBe(true);
    expect(
      getGatewayRouteCatalog().some(
        (route) =>
          route.path === '/api/v1/admin/users/{id}/update' &&
          route.method === 'PATCH',
      ),
    ).toBe(true);
    expect(
      getGatewayRouteCatalog().some(
        (route) =>
          route.path === '/api/v1/auctions/{id}/bids' &&
          route.method === 'POST' &&
          route.upstreamSourceStatus === 'implemented',
      ),
    ).toBe(true);
    expect(
      getGatewayRouteCatalog().some(
        (route) =>
          route.path === '/api/v1/auction/auctions' &&
          route.method === 'GET' &&
          route.upstreamService === 'auction',
      ),
    ).toBe(true);
    expect(
      getGatewayRouteCatalog().some((route) =>
        route.path.startsWith('/api/v1/auctions-service/'),
      ),
    ).toBe(false);
    expect(
      getGatewayRouteCatalog().some(
        (route) =>
          route.path === '/api/v1/commerce/health' &&
          route.method === 'GET' &&
          route.upstreamService === 'commerce',
      ),
    ).toBe(true);
    expect(
      getGatewayRouteCatalog().some(
        (route) => route.path === '/api/v1/_gateway/routes',
      ),
    ).toBe(false);
  });

  it('documents canonical public paths once while retaining service aliases in the runtime route catalog', () => {
    const document: {
      paths: Record<string, unknown>;
      tags: unknown[];
      components: { securitySchemes: Record<string, unknown> };
    } = { paths: {}, tags: [], components: { securitySchemes: {} } };

    addGatewayProxyOperations(document);
    const paths = document.paths as Record<string, Record<string, unknown>>;

    // Canonical paths remain documented for frontend use.
    expect(paths['/api/v1/auth/login']?.post).toBeDefined();
    expect(paths['/api/v1/me']?.get).toBeDefined();
    expect(paths['/api/v1/admin/users/{id}/update']?.patch).toBeDefined();
    expect(paths['/api/v1/products']?.get).toBeDefined();
    expect(paths['/api/v1/products/{id}']?.get).toBeDefined();
    expect(paths['/api/v1/products/mine']?.get).toBeDefined();
    expect(paths['/api/v1/products/mine']?.get).toMatchObject({
      security: [{ bearer: [] }],
    });
    expect(paths['/api/v1/categories']?.get).toBeDefined();
    expect(paths['/api/v1/skus/verify']?.post).toBeDefined();
    expect(paths['/api/v1/search/products']?.get).toBeDefined();
    expect(paths['/api/v1/discovery/products']?.get).toBeDefined();
    expect(paths['/api/v1/cart']?.get).toBeDefined();
    expect(paths['/api/v1/auctions']?.get).toBeDefined();
    expect(paths['/api/v1/auctions']?.post).toBeDefined();
    expect(paths['/api/v1/auctions/{id}']?.get).toBeDefined();
    expect(paths['/api/v1/auctions/{id}']?.put).toBeDefined();
    expect(paths['/api/v1/auctions/{id}/bids']?.get).toBeDefined();
    expect(paths['/api/v1/auctions/{id}/bids']?.post).toBeDefined();
    expect(paths['/api/v1/auctions/{id}/deposit']?.get).toBeDefined();
    expect(paths['/api/v1/auctions/{id}/deposit']?.post).toBeDefined();
    expect(
      (paths['/api/v1/auctions/{id}/deposit']?.post as any)?.requestBody,
    ).toBeUndefined();
    expect(
      (paths['/api/v1/auctions/{id}/bids']?.post as any)?.parameters,
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'Idempotency-Key',
          in: 'header',
          required: true,
        }),
      ]),
    );
    expect(paths['/api/v1/auctions/{id}/cancel']?.post).toBeDefined();
    expect(paths['/api/v1/auctions/{id}/admin-cancel']?.post).toBeDefined();
    expect(paths['/api/v1/auctions/{id}/invitations']?.post).toBeDefined();
    expect(
      paths['/api/v1/auctions/{id}/invitations/{id2}/remove']?.post,
    ).toBeDefined();
    expect(paths['/api/v1/health']?.get).toBeDefined();
    expect(paths['/api/v1/shipments']?.get).toMatchObject({
      'x-nexus-integration': {
        service: 'fulfillment',
        sourceStatus: 'implemented',
      },
    });
    expect(paths['/api/v1/shipments']?.post).toBeDefined();
    expect(paths['/api/v1/shipments/{id}/status']?.post).toBeDefined();
    expect(paths['/api/v1/warehouses']?.get).toBeUndefined();
    expect(paths['/api/v1/shipping']?.get).toBeUndefined();
    expect(paths['/api/v1/analytics']?.get).toBeUndefined();
    expect(paths['/api/v1/broker/health']?.get).toMatchObject({
      security: [{ bearer: [] }],
      'x-nexus-integration': {
        service: 'notification',
        requiredPrivileges: ['SYSTEM.HEALTH.VIEW'],
        sourceStatus: 'implemented',
      },
    });
    expect(paths['/api/v1/broker/metrics']?.get).toMatchObject({
      security: [{ bearer: [] }],
      'x-nexus-integration': {
        service: 'notification',
        requiredPrivileges: ['SYSTEM.HEALTH.VIEW'],
        sourceStatus: 'implemented',
      },
    });
    expect(paths['/api/v1/promotions']?.get).toBeDefined();
    expect(paths['/api/v1/vouchers']?.get).toMatchObject({
      security: [],
      'x-nexus-integration': {
        service: 'commerce',
        sourceStatus: 'implemented',
      },
    });
    expect(paths['/api/v1/orders/{id}/payment-status']?.get).toMatchObject({
      security: [{ bearer: [] }],
      'x-nexus-integration': {
        service: 'commerce',
        requiredPrivileges: ['ORDER.VIEW'],
        sourceStatus: 'implemented',
      },
    });
    expect(paths['/api/v1/payments/{id}/mock/complete']?.post).toMatchObject({
      security: [{ bearer: [] }],
      'x-nexus-integration': {
        service: 'commerce',
        requiredPrivileges: ['ORDER.VIEW'],
        sourceStatus: 'implemented',
      },
    });
    expect(paths['/api/v1/invoices/{id}/download']?.get).toMatchObject({
      security: [{ bearer: [] }, {}],
      'x-nexus-integration': {
        service: 'commerce',
        requiredPrivileges: ['ORDER.VIEW'],
        sourceStatus: 'implemented',
      },
    });
    expect(paths['/api/v1/reports/kpis']?.get).toBeDefined();
    expect(paths['/api/v1/admin/inventory/adjustments']?.post).toBeDefined();
    expect(paths['/api/v1/inventory/balances']?.get).toBeDefined();
    expect(paths['/api/v1/notification-preferences']?.get).toBeDefined();
    expect(paths['/api/v1/event-logs/{id}']?.get).toBeDefined();
    expect(paths['/api/v1/device-tokens']?.post).toBeDefined();
    expect(paths['/api/v1/notifications']?.get).toBeDefined();
    expect(paths['/api/v1/notifications/unread-count']?.get).toBeDefined();
    expect(paths['/api/v1/notifications/{id}/read']?.post).toBeDefined();
    expect(paths['/api/v1/notifications/read-all']?.post).toBeDefined();
    expect(paths['/api/v1/webhooks/sendgrid']?.post?.security).toEqual([]);
    expect(paths['/api/v1/products/{id}/images/{id2}']?.patch).toBeDefined();
    expect(paths['/api/v1/products/{id}/skus/{id2}']?.patch).toBeDefined();
    expect(paths['/api/v1/reports/events/ingest']?.post).toBeUndefined();
    expect(paths['/api/v1/reports/consumer/consume']?.post).toBeUndefined();
    expect(
      paths['/api/v1/internal/checkout-sessions/{id}/payment-result']?.post,
    ).toBeUndefined();
    expect(paths['/api/v1/seller/orders/statistics']?.get).toBeDefined();
    expect(paths['/api/v1/seller/reports/summary']?.get).toBeDefined();
    const signedDownload = paths['/api/v1/reports/exports/{id}/download']
      ?.get as
      | {
          parameters?: Array<Record<string, unknown>>;
          security?: Array<Record<string, unknown>>;
        }
      | undefined;
    expect(signedDownload?.security).toEqual([]);
    expect(
      signedDownload?.parameters?.some(
        (parameter) =>
          parameter.name === 'token' &&
          parameter.in === 'query' &&
          parameter.required === true,
      ),
    ).toBe(true);

    // Duplicate aliases are not published in Swagger, avoiding two entries for one operation.
    expect(paths['/api/v1/identity/auth/login']).toBeUndefined();
    expect(paths['/api/v1/identity/me']).toBeUndefined();
    expect(paths['/api/v1/catalog/products']).toBeUndefined();
    expect(paths['/api/v1/commerce/cart']).toBeUndefined();
    expect(paths['/api/v1/auction/auctions']).toBeUndefined();
    expect(paths['/api/v1/fulfillment/shipments']).toBeUndefined();
    expect(paths['/api/v1/reporting/analytics']).toBeUndefined();
    expect(paths['/api/v1/notification/broker/metrics']).toBeUndefined();
    expect(paths['/api/v1/commerce/seller/orders']).toBeUndefined();
    expect(paths['/api/v1/reporting/seller/reports/summary']).toBeUndefined();

    // Aliases remain represented in diagnostics/runtime mapping; this change affects docs only.
    expect(
      getGatewayRouteCatalog().some(
        (route) =>
          route.path === '/api/v1/identity/auth/login' &&
          route.method === 'POST',
      ),
    ).toBe(true);
    expect(
      getGatewayRouteCatalog().some(
        (route) =>
          route.path === '/api/v1/notification/broker/metrics' &&
          route.method === 'GET',
      ),
    ).toBe(true);
    expect(
      getGatewayRouteCatalog().some(
        (route) =>
          route.path === '/api/v1/catalog/products' && route.method === 'GET',
      ),
    ).toBe(true);
  });

  it('documents client-controlled user pagination and both search query names in the Gateway Swagger', () => {
    const document: {
      paths: Record<string, unknown>;
      tags: unknown[];
      components: { securitySchemes: Record<string, unknown> };
    } = { paths: {}, tags: [], components: { securitySchemes: {} } };

    addGatewayProxyOperations(document);
    const operation = (
      document.paths['/api/v1/admin/users'] as Record<
        string,
        { parameters?: Array<Record<string, unknown>> }
      >
    ).get;
    const parameters = operation?.parameters || [];
    const byName = new Map(
      parameters.map((parameter) => [parameter.name, parameter]),
    );

    expect(byName.has('search')).toBe(true);
    expect(byName.has('query')).toBe(true);
    expect(byName.get('page')?.schema).toMatchObject({
      type: 'integer',
      minimum: 1,
      default: 1,
    });
    expect(byName.get('limit')?.deprecated).not.toBe(true);
    expect(byName.get('limit')?.description).toContain(
      'requested by the client',
    );
    expect(byName.get('limit')?.schema).toMatchObject({
      type: 'integer',
      minimum: 1,
      maximum: 100,
      default: 10,
      example: 20,
    });
  });

  it('generates a matching Bearer security scheme and applies it to protected proxy operations', () => {
    const document: {
      paths: Record<string, unknown>;
      tags: unknown[];
      components: { securitySchemes: Record<string, unknown> };
    } = { paths: {}, tags: [], components: { securitySchemes: {} } };

    addGatewayProxyOperations(document);

    expect(document.components.securitySchemes.bearer).toMatchObject({
      type: 'http',
      scheme: 'bearer',
      bearerFormat: 'JWT',
    });

    const meOperation = (
      document.paths['/api/v1/me'] as Record<
        string,
        { security?: Array<Record<string, unknown>> }
      >
    ).get;
    expect(meOperation?.security).toEqual([{ bearer: [] }]);

    const loginOperation = (
      document.paths['/api/v1/auth/login'] as Record<
        string,
        { security?: Array<Record<string, unknown>> }
      >
    ).post;
    expect(loginOperation?.security).toEqual([]);

    const guestCartOperation = (
      document.paths['/api/v1/cart'] as Record<
        string,
        { security?: Array<Record<string, unknown>> }
      >
    ).get;
    expect(guestCartOperation?.security).toEqual([{ bearer: [] }, {}]);
  });

  it('uses privileges actually seeded for Catalog and Commerce promotion operations', () => {
    expect(policyFor('catalog', 'POST', '/products')?.permissions).toEqual([
      'PRODUCT.CREATE',
    ]);
    expect(policyFor('catalog', 'GET', '/products')?.anonymous).toBe(true);
    const sellerProductListPolicy = policyFor(
      'catalog',
      'GET',
      '/products/mine',
    );
    expect(sellerProductListPolicy?.permissions).toEqual(['PRODUCT.LIST']);
    expect(sellerProductListPolicy?.anonymous).not.toBe(true);
    for (const method of ['GET', 'POST', 'PATCH', 'DELETE']) {
      if (method === 'GET')
        expect(
          policyFor('commerce', method, '/promotions')?.permissions,
        ).toEqual(['PROMOTION.MANAGE']);
      else if (method === 'POST')
        expect(
          policyFor('commerce', method, '/promotions')?.permissions,
        ).toEqual(['PROMOTION.MANAGE']);
      else
        expect(
          policyFor('commerce', method, '/promotions/abc')?.permissions,
        ).toEqual(['PROMOTION.MANAGE']);
    }
    expect(
      policyFor('commerce', 'POST', '/payments/webhooks/mock')?.anonymous,
    ).toBe(true);
    expect(
      policyFor('commerce', 'GET', '/payments/vnpay/return')?.anonymous,
    ).toBe(true);
    expect(policyFor('commerce', 'GET', '/payments/vnpay/ipn')?.anonymous).toBe(
      true,
    );
    expect(
      policyFor('commerce', 'POST', '/checkout/abc/cancel')?.permissions,
    ).toContain('CHECKOUT.START');
    expect(
      policyFor('commerce', 'POST', '/auction-orders/abc/address')?.permissions,
    ).toContain('CHECKOUT.START');
  });

  it('enforces the Reporting privilege and preserves signed-download access', () => {
    expect(
      policyFor('reporting', 'GET', '/reports/kpis')?.permissions,
    ).toContain('REPORT.VIEW');
    expect(
      policyFor('reporting', 'GET', '/reports/exports/export-123/download'),
    ).toMatchObject({ anonymous: true });
    expect(policyFor('fulfillment', 'GET', '/inventory/sku-1')).toBeUndefined();
    expect(
      policyFor('commerce', 'POST', '/payments/provider-callback'),
    ).toBeUndefined();
    expect(
      policyFor('commerce', 'POST', '/orders/from-auction'),
    ).toBeUndefined();
  });
  it('documents DTO-aligned Swagger examples and multipart image uploads', () => {
    const document: {
      paths: Record<string, unknown>;
      tags: unknown[];
      components: { securitySchemes: Record<string, unknown> };
    } = { paths: {}, tags: [], components: { securitySchemes: {} } };

    addGatewayProxyOperations(document);
    const paths = document.paths as Record<string, Record<string, any>>;

    expect(
      paths['/api/v1/auth/login']?.post?.requestBody?.content?.[
        'application/json'
      ]?.examples?.sample?.value,
    ).toMatchObject({
      username: 'demo.buyer01@nexus.local',
      password: 'NexusUser123',
    });
    expect(paths['/api/v1/auth/login']?.post?.description).toContain(
      'SEED_DEMO_PASSWORD',
    );
    expect(
      paths['/api/v1/auth/forgot-password']?.post?.requestBody?.content?.[
        'application/json'
      ]?.examples?.sample?.value,
    ).toEqual({ email: 'demo.buyer01@nexus.local' });
    expect(paths['/api/v1/auth/forgot-password']?.post?.description).toContain(
      'does not send an email',
    );
    const invoiceDownload = paths['/api/v1/invoices/{id}/download']?.get;
    expect(invoiceDownload?.description).toContain(
      'both expires and signature',
    );
    expect(invoiceDownload?.parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'expires',
          in: 'query',
          required: false,
        }),
        expect.objectContaining({
          name: 'signature',
          in: 'query',
          required: false,
        }),
      ]),
    );
    expect(
      paths['/api/v1/me']?.patch?.requestBody?.content?.['application/json']
        ?.examples?.sample?.value,
    ).toMatchObject({
      email: 'demo.buyer01@nexus.local',
      dateOfBirth: '1998-02-12',
    });
    expect(paths['/api/v1/orders/{id}/payment-status']?.get).toBeDefined();
    expect(
      paths['/api/v1/payments/{id}/mock/complete']?.post?.requestBody
        ?.content?.['application/json']?.examples?.sample?.value,
    ).toEqual({ status: 'SUCCEEDED' });
    expect(
      paths['/api/v1/payments/{id}/mock/complete']?.post?.requestBody
        ?.content?.['application/json']?.schema,
    ).toMatchObject({
      type: 'object',
      properties: { status: { type: 'string' } },
    });
    expect(
      paths['/api/v1/payments/webhooks/{provider}']?.post?.requestBody
        ?.content?.['application/json']?.examples?.sample?.value,
    ).toMatchObject({
      vnp_Version: '2.1.0',
      vnp_Amount: '12500000',
      vnp_SecureHash: 'PASTE_VNPAY_SECURE_HASH_HERE',
      orderId: expect.any(String),
    });
    expect(
      paths['/api/v1/payments/webhooks/{provider}']?.post?.description,
    ).toContain('does not enforce that timestamped HMAC contract');
    expect(
      paths['/api/v1/payments/webhooks/{provider}']?.post?.parameters?.find(
        (parameter: any) => parameter.name === 'provider',
      )?.schema,
    ).toMatchObject({ type: 'string', example: 'vnpay' });
    expect(
      paths['/api/v1/auth/reset-password']?.post?.requestBody?.content?.[
        'application/json'
      ]?.examples?.sample?.value.resetToken.length,
    ).toBeGreaterThanOrEqual(32);
    expect(paths['/api/v1/checkout/quote']?.post?.requestBody?.required).toBe(
      false,
    );
    expect(
      paths['/api/v1/auction-orders/{id}/address']?.post?.requestBody
        ?.content?.['application/json']?.examples?.sample?.value,
    ).toMatchObject({
      address: {
        recipientName: expect.any(String),
        phone: expect.any(String),
      },
    });
    expect(
      paths['/api/v1/checkout/quote']?.post?.requestBody?.content?.[
        'application/json'
      ]?.examples?.sample?.value,
    ).toEqual({});

    expect(paths['/api/v1/payments/vnpay/return']?.get?.description).toContain(
      'genuine signature generated by VNPay',
    );
    expect(
      paths['/api/v1/checkout/{id}/confirm']?.post?.requestBody?.content?.[
        'application/json'
      ]?.examples?.sample?.value,
    ).toMatchObject({
      address: {
        recipientName: expect.any(String),
        phone: expect.stringMatching(/^\+84/),
        addressLine1: expect.any(String),
        district: expect.any(String),
        city: expect.any(String),
        postalCode: expect.any(String),
        countryCode: 'VN',
      },
      paymentMethod: 'CARD',
    });
    expect(
      paths['/api/v1/products/{id}/images/upload']?.post?.requestBody
        ?.content?.['multipart/form-data']?.schema,
    ).toMatchObject({
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
      required: ['file'],
    });
    expect(
      paths['/api/v1/chat/conversations/{id}/messages/attachments']?.post
        ?.requestBody?.content?.['multipart/form-data']?.schema,
    ).toMatchObject({
      type: 'object',
      required: ['files'],
      properties: {
        files: {
          type: 'array',
          minItems: 1,
          maxItems: 5,
          items: { type: 'string', format: 'binary' },
        },
        caption: { type: 'string', maxLength: 1000 },
      },
    });
    expect(
      paths['/api/v1/chat/conversations/{id}/calls']?.post?.requestBody,
    ).toBeUndefined();
    expect(
      paths['/api/v1/chat/conversations/{id}/calls/{id2}/accept']?.post
        ?.requestBody,
    ).toBeUndefined();
    expect(
      paths['/api/v1/chat/conversations/{id}/calls/{id2}/signal']?.post
        ?.requestBody?.content?.['application/json']?.examples?.sample?.value,
    ).toMatchObject({
      signalType: 'OFFER',
      payload: { type: 'offer' },
    });
    expect(
      paths['/api/v1/chat/conversations/{id}/products']?.post?.requestBody
        ?.content?.['application/json']?.examples?.sample?.value,
    ).toMatchObject({
      productId: expect.any(String),
    });
    expect(paths['/api/v1/cart/merge']?.post?.requestBody).toBeUndefined();
    expect(
      paths['/api/v1/notifications/read-all']?.post?.requestBody,
    ).toBeUndefined();
    expect(
      paths['/api/v1/seller/reports/exports']?.post?.requestBody,
    ).toBeUndefined();
    expect(
      paths['/api/v1/orders/{id}/invoices']?.post?.requestBody,
    ).toBeUndefined();
    expect(
      paths['/api/v1/invoices/{id}/retry']?.post?.requestBody,
    ).toBeUndefined();

    const notificationHistoryParams = paths['/api/v1/notifications']?.get
      ?.parameters as Array<Record<string, any>>;
    expect(
      notificationHistoryParams.find(
        (parameter) => parameter.name === 'unreadOnly',
      )?.schema,
    ).toMatchObject({
      type: 'string',
      enum: ['true', 'false'],
    });
    const movementParams = paths['/api/v1/inventory/movements']?.get
      ?.parameters as Array<Record<string, any>>;
    expect(movementParams.some((parameter) => parameter.name === 'from')).toBe(
      false,
    );
    expect(movementParams.some((parameter) => parameter.name === 'to')).toBe(
      false,
    );

    const sendgridOperation = paths['/api/v1/webhooks/sendgrid']?.post;
    expect(
      sendgridOperation?.requestBody?.content?.['application/json']?.examples
        ?.sample?.value,
    ).toMatchObject([
      {
        event: 'delivered',
        sg_event_id: expect.any(String),
        sg_message_id: expect.any(String),
      },
    ]);
    expect(
      sendgridOperation?.requestBody?.content?.['application/json']?.schema,
    ).toMatchObject({
      type: 'array',
      items: { type: 'object', properties: { event: { type: 'string' } } },
    });
    expect(
      sendgridOperation?.parameters?.map((parameter: any) => parameter.name),
    ).toContain('X-Twilio-Email-Event-Webhook-Signature');
    expect(
      paths['/api/v1/payments/vnpay/return']?.get?.['x-nexus-integration'],
    ).toMatchObject({ sourceStatus: 'implemented' });
    expect(
      paths['/api/v1/cart/items/{id}']?.patch?.parameters?.find(
        (parameter: any) => parameter.name === 'id',
      )?.schema,
    ).toMatchObject({ type: 'string', example: 'sku_01HXYZ0001' });
    expect(
      paths['/api/v1/transactions/{id}/{id2}/ratings']?.post?.parameters?.find(
        (parameter: any) => parameter.name === 'id',
      )?.schema,
    ).toMatchObject({ type: 'string', example: 'ORDER' });
    expect(paths['/api/v1/payments/{orderCode}']?.get).toMatchObject({
      'x-nexus-integration': { sourceStatus: 'implemented' },
    });
    expect(paths['/api/v1/payments/{orderCode}/cancel']?.post).toMatchObject({
      'x-nexus-integration': { sourceStatus: 'implemented' },
    });
    expect(
      paths['/api/v1/payments/{orderCode}/cancel']?.post?.requestBody,
    ).toMatchObject({
      required: false,
      content: {
        'application/json': {
          examples: {
            sample: { value: { reason: expect.any(String) } },
          },
        },
      },
    });
    expect(
      paths['/api/v1/payments/{orderCode}']?.get?.parameters?.find(
        (parameter: any) => parameter.name === 'orderCode',
      )?.schema,
    ).toMatchObject({ type: 'string', example: '20261122000123' });
    expect(
      paths['/api/v1/admin/system/configs/{id}']?.patch?.parameters?.find(
        (parameter: any) => parameter.name === 'id',
      )?.schema,
    ).toMatchObject({ type: 'string', example: 'ALLOW_SELF_REGISTRATION' });
  });

  it('uses the actual upstream global prefixes for Catalog and Fulfillment', () => {
    const values: Record<string, string> = {
      CATALOG_UPSTREAM_PREFIX: '',
      FULFILLMENT_UPSTREAM_PREFIX: '',
      COMMERCE_UPSTREAM_PREFIX: '',
      AUCTION_UPSTREAM_PREFIX: '',
    };
    const config = new GatewayConfigService({
      get: (key: string) => values[key],
    } as never);

    expect(config.getUpstreamPrefix('identity')).toBe('/api/v1');
    expect(config.getUpstreamPrefix('catalog')).toBe('/api/v1');
    expect(config.getUpstreamPrefix('fulfillment')).toBe('/api/v1');
    expect(config.getUpstreamPrefix('commerce')).toBe('');
    expect(config.getUpstreamPrefix('auction')).toBe('');

    values.FULFILLMENT_UPSTREAM_PREFIX = '/custom-prefix';
    expect(config.getUpstreamPrefix('fulfillment')).toBe('/custom-prefix');
  });
});
