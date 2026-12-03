import type {
  GatewayRoutePolicy,
  GatewayServiceName,
} from './gateway.types.js';

const p = (
  service: GatewayServiceName,
  method: string,
  path: RegExp,
  permissions?: string[],
  extra: Pick<GatewayRoutePolicy, 'roles' | 'anonymous' | 'optionalAuth'> = {},
): GatewayRoutePolicy => ({ service, method, path, permissions, ...extra });

/** Legacy service-prefix aliases; keep runtime resolution and route diagnostics in sync. */
export const GATEWAY_SERVICE_ALIASES: Record<
  GatewayServiceName,
  readonly string[]
> = {
  identity: ['identity'],
  catalog: ['catalog'],
  commerce: ['commerce'],
  // Keep the singular compatibility prefix; /auctions-service has been retired.
  auction: ['auction'],
  fulfillment: ['fulfillment'],
  notification: ['notification'],
  reporting: ['reporting'],
  chat: ['chat'],
};

/**
 * Canonical public namespaces shared by the proxy resolver and Swagger generator.
 * Keep this list limited to namespaces backed by current public controllers.
 * Internal service routes and health probes are intentionally excluded.
 */
export const GATEWAY_DIRECT_PREFIXES: Record<
  GatewayServiceName,
  readonly string[]
> = {
  identity: ['/auth', '/me', '/admin', '/users', '/transactions'],
  catalog: ['/products', '/categories', '/skus', '/search', '/discovery'],
  commerce: [
    '/seller/orders',
    '/seller/dashboard',
    '/seller/inventory',
    '/cart',
    '/wallet',
    '/checkout',
    '/auction-orders',
    '/orders',
    '/payments',
    '/invoices',
    '/promotions',
    '/vouchers',
    '/health',
  ],
  auction: ['/auctions'],
  fulfillment: ['/admin/inventory', '/inventory', '/shipments', '/shipping'],
  notification: [
    '/notifications',
    '/notification-preferences',
    '/event-logs',
    '/device-tokens',
    '/webhooks',
    '/broker',
  ],
  reporting: ['/seller/reports', '/reports', '/admin/reports'],
  // Chat is exposed only through the explicit /chat service alias.
  chat: [],
};

/**
 * Explicit gateway policies based on the Project Nexus SRS privileges table.
 * A route without a matching policy is denied by default instead of being
 * forwarded without authorization.
 */
export const GATEWAY_ROUTE_POLICIES: GatewayRoutePolicy[] = [
  // Only these Identity endpoints are intentionally available before login.
  p(
    'identity',
    'POST',
    /^\/auth\/(register|login|refresh|forgot-password|reset-password)$/,
    undefined,
    { anonymous: true },
  ),
  p('identity', 'POST', /^\/auth\/logout$/, ['AUTH.LOGOUT']),

  p('identity', 'GET', /^\/me$/, ['PROFILE.VIEW']),
  p('identity', 'PATCH', /^\/me$/, ['PROFILE.UPDATE']),
  p('identity', 'GET', /^\/me\/addresses$/, ['PROFILE.VIEW']),
  p('identity', 'POST', /^\/me\/addresses$/, ['PROFILE.UPDATE']),
  p('identity', 'PATCH', /^\/me\/addresses\/[^/]+$/, ['PROFILE.UPDATE']),
  p('identity', 'DELETE', /^\/me\/addresses\/[^/]+$/, ['PROFILE.UPDATE']),
  p('identity', 'PATCH', /^\/me\/password$/, ['PROFILE.CHANGE_PASSWORD']),
  p('identity', 'GET', /^\/me\/sessions$/, ['PROFILE.VIEW']),
  p('identity', 'DELETE', /^\/me\/sessions\/[^/]+$/, ['AUTH.LOGOUT']),
  p('identity', 'GET', /^\/me\/active-mode$/, ['PROFILE.VIEW']),
  p('identity', 'PATCH', /^\/me\/active-mode$/, ['PROFILE.UPDATE']),
  p('identity', 'POST', /^\/me\/seller-upgrade-requests$/, [
    'SELLER_APPLICATION.SUBMIT',
  ]),
  p('identity', 'GET', /^\/me\/seller-upgrade-requests$/, [
    'SELLER_APPLICATION.VIEW_OWN',
  ]),
  p('identity', 'POST', /^\/me\/seller-upgrade-requests\/[^/]+\/cancel$/, [
    'SELLER_APPLICATION.VIEW_OWN',
  ]),

  p('identity', 'GET', /^\/admin\/users$/, ['USER.LIST']),
  p('identity', 'POST', /^\/admin\/users$/, ['USER.CREATE']),
  p('identity', 'GET', /^\/admin\/users\/[^/]+\/reputation$/, [
    'USER.REPUTATION.VIEW',
  ]),
  p('identity', 'GET', /^\/admin\/users\/[^/]+\/penalties$/, [
    'REPUTATION.PENALTY.VIEW',
  ]),
  p('identity', 'POST', /^\/admin\/users\/[^/]+\/penalties$/, [
    'REPUTATION.PENALTY.APPLY',
  ]),
  p('identity', 'POST', /^\/admin\/users\/[^/]+\/reputation-adjustments$/, [
    'USER.REPUTATION.ADJUST',
  ]),
  p('identity', 'GET', /^\/admin\/users\/[^/]+$/, ['USER.VIEW']),
  p('identity', 'PATCH', /^\/admin\/users\/[^/]+$/, ['USER.UPDATE']),
  p('identity', 'PATCH', /^\/admin\/users\/[^/]+\/update$/, ['USER.UPDATE']),
  p('identity', 'DELETE', /^\/admin\/users\/[^/]+$/, ['USER.DELETE']),
  p('identity', 'PATCH', /^\/admin\/users\/[^/]+\/password$/, [
    'USER.CHANGE_PASSWORD',
  ]),
  p('identity', 'PUT', /^\/admin\/users\/[^/]+\/roles$/, ['USER.UPDATE']),
  p('identity', 'GET', /^\/admin\/roles$/, ['ROLE.LIST']),
  p('identity', 'POST', /^\/admin\/roles$/, ['ROLE.CREATE']),
  p('identity', 'GET', /^\/admin\/roles\/[^/]+$/, ['ROLE.VIEW']),
  p('identity', 'PATCH', /^\/admin\/roles\/[^/]+$/, ['ROLE.UPDATE']),
  p('identity', 'DELETE', /^\/admin\/roles\/[^/]+$/, ['ROLE.DELETE']),
  p('identity', 'GET', /^\/admin\/privileges$/, ['ROLE.VIEW']),
  p('identity', 'GET', /^\/admin\/system\/configs$/, ['SYSTEM.CONFIG.VIEW']),
  p('identity', 'PATCH', /^\/admin\/system\/configs\/[^/]+$/, [
    'SYSTEM.CONFIG.UPDATE',
  ]),
  p('identity', 'GET', /^\/admin\/audit-logs$/, ['AUDIT_LOG.VIEW']),
  p('identity', 'GET', /^\/admin\/system\/health$/, ['SYSTEM.HEALTH.VIEW']),
  p('identity', 'GET', /^\/admin\/seller-upgrade-requests$/, [
    'SELLER_APPLICATION.REVIEW',
  ]),
  p('identity', 'GET', /^\/admin\/seller-upgrade-requests\/[^/]+$/, [
    'SELLER_APPLICATION.REVIEW',
  ]),
  p(
    'identity',
    'POST',
    /^\/admin\/seller-upgrade-requests\/[^/]+\/(approve|reject)$/,
    ['SELLER_APPLICATION.REVIEW'],
  ),
  p('identity', 'POST', /^\/admin\/ratings\/[^/]+\/disputes$/, [
    'USER.REPUTATION.ADJUST',
  ]),
  p('identity', 'POST', /^\/admin\/reputation-disputes\/[^/]+\/resolve$/, [
    'USER.REPUTATION.ADJUST',
  ]),
  p(
    'identity',
    'GET',
    /^\/users\/[^/]+\/reputation(\/history|\/badges|\/eligibility|\/privileges)?$/,
    ['REPUTATION.VIEW'],
  ),
  p('identity', 'GET', /^\/users\/[^/]+\/ratings$/, ['REPUTATION.VIEW']),
  p('identity', 'POST', /^\/transactions\/[^/]+\/[^/]+\/ratings$/, [
    'REPUTATION.RATE',
  ]),

  // Catalog: expose endpoints implemented by its current controllers.
  p('catalog', 'GET', /^\/products$/, undefined, { anonymous: true }),
  // This seller-owned listing must precede the generic public product-detail rule.
  p('catalog', 'GET', /^\/products\/mine$/, ['PRODUCT.LIST']),
  p('catalog', 'GET', /^\/products\/[^/]+$/, undefined, { anonymous: true }),
  p('catalog', 'GET', /^\/search\/products$/, undefined, { anonymous: true }),
  p('catalog', 'GET', /^\/discovery\/products$/, undefined, {
    anonymous: true,
  }),
  p('catalog', 'POST', /^\/skus\/verify$/, undefined, { anonymous: true }),
  p('catalog', 'GET', /^\/skus\/lookup$/, ['PRODUCT.LIST']),
  p('catalog', 'POST', /^\/products$/, ['PRODUCT.CREATE']),
  p('catalog', 'PATCH', /^\/products\/[^/]+$/, ['PRODUCT.UPDATE']),
  p('catalog', 'POST', /^\/products\/[^/]+\/status$/, ['PRODUCT.UPDATE']),
  p('catalog', 'DELETE', /^\/products\/[^/]+$/, ['PRODUCT.DELETE']),
  p('catalog', 'POST', /^\/products\/[^/]+\/images\/upload$/, [
    'PRODUCT.UPDATE',
  ]),
  p('catalog', 'POST', /^\/products\/[^/]+\/images$/, ['PRODUCT.UPDATE']),
  p('catalog', 'PATCH', /^\/products\/[^/]+\/images\/[^/]+$/, [
    'PRODUCT.UPDATE',
  ]),
  p('catalog', 'DELETE', /^\/products\/[^/]+\/images\/[^/]+$/, [
    'PRODUCT.UPDATE',
  ]),
  p('catalog', 'POST', /^\/products\/[^/]+\/skus$/, ['PRODUCT.UPDATE']),
  p('catalog', 'PATCH', /^\/products\/[^/]+\/skus\/[^/]+$/, ['PRODUCT.UPDATE']),
  p('catalog', 'DELETE', /^\/products\/[^/]+\/skus\/[^/]+$/, [
    'PRODUCT.UPDATE',
  ]),
  p('catalog', 'GET', /^\/categories$/, undefined, { anonymous: true }),
  p('catalog', 'GET', /^\/categories\/[^/]+$/, undefined, { anonymous: true }),
  p('catalog', 'POST', /^\/categories$/, ['CATEGORY.CREATE']),
  p('catalog', 'PATCH', /^\/categories\/[^/]+$/, ['CATEGORY.UPDATE']),
  p('catalog', 'DELETE', /^\/categories\/[^/]+$/, ['CATEGORY.DELETE']),

  // Fulfillment: inventory operations are implemented and require the seeded
  // SHIPPING.MANUAL_OVERRIDE privilege (Admin / Support Staff). Internal
  // reservation/allocation endpoints remain service-to-service only.
  p('fulfillment', 'POST', /^\/admin\/inventory\/adjustments$/, [
    'SHIPPING.MANUAL_OVERRIDE',
  ]),
  p('fulfillment', 'GET', /^\/inventory\/warehouses$/, [
    'SHIPPING.MANUAL_OVERRIDE',
  ]),
  p('fulfillment', 'GET', /^\/inventory\/balances$/, [
    'SHIPPING.MANUAL_OVERRIDE',
  ]),
  p('fulfillment', 'GET', /^\/inventory\/skus\/[^/]+$/, [
    'SHIPPING.MANUAL_OVERRIDE',
  ]),
  p('fulfillment', 'GET', /^\/inventory\/movements$/, [
    'SHIPPING.MANUAL_OVERRIDE',
  ]),

  // Notification business APIs and privileged broker diagnostics.
  p('notification', 'GET', /^\/notification-preferences$/, [
    'NOTIFICATION.MANAGE_PREFERENCE',
  ]),
  p('notification', 'PUT', /^\/notification-preferences$/, [
    'NOTIFICATION.MANAGE_PREFERENCE',
  ]),
  p('notification', 'GET', /^\/notifications$/, ['NOTIFICATION.VIEW']),
  p('notification', 'GET', /^\/notifications\/unread-count$/, [
    'NOTIFICATION.VIEW',
  ]),
  p('notification', 'POST', /^\/notifications\/[^/]+\/read$/, [
    'NOTIFICATION.VIEW',
  ]),
  p('notification', 'POST', /^\/notifications\/read-all$/, [
    'NOTIFICATION.VIEW',
  ]),
  p('notification', 'GET', /^\/event-logs$/, ['EVENT_LOG.VIEW']),
  p('notification', 'GET', /^\/event-logs\/[^/]+$/, ['EVENT_LOG.VIEW_DETAIL']),
  p('notification', 'POST', /^\/device-tokens$/, [
    'NOTIFICATION.MANAGE_PREFERENCE',
  ]),
  p('notification', 'DELETE', /^\/device-tokens\/[^/]+$/, [
    'NOTIFICATION.MANAGE_PREFERENCE',
  ]),
  // SendGrid validates the signed raw webhook payload in Notification itself.
  p('notification', 'POST', /^\/webhooks\/sendgrid$/, undefined, {
    anonymous: true,
  }),
  p('notification', 'GET', /^\/broker\/health$/, ['SYSTEM.HEALTH.VIEW']),
  p('notification', 'GET', /^\/broker\/metrics$/, ['SYSTEM.HEALTH.VIEW']),

  // Auction: these policies match the current AuctionServiceController.
  // Public listing is intentionally guest-accessible. Detail and bid-history
  // support guests, but validate any supplied Bearer token and enforce
  // AUCTION.VIEW. Mutations mirror the exact privileges declared upstream.
  // Chat: Buyer/Seller conversations are scoped to the two verified participants.
  p('chat', 'GET', /^\/conversations\/unread-count$/, undefined, {
    roles: ['BUYER', 'SELLER'],
  }),
  p('chat', 'GET', /^\/conversations$/, undefined, {
    roles: ['BUYER', 'SELLER'],
  }),
  p('chat', 'POST', /^\/conversations$/, undefined, {
    roles: ['BUYER', 'SELLER'],
  }),
  p('chat', 'GET', /^\/conversations\/[^/]+$/, undefined, {
    roles: ['BUYER', 'SELLER'],
  }),
  p('chat', 'GET', /^\/conversations\/[^/]+\/presence$/, undefined, {
    roles: ['BUYER', 'SELLER'],
  }),
  p('chat', 'GET', /^\/conversations\/[^/]+\/messages$/, undefined, {
    roles: ['BUYER', 'SELLER'],
  }),
  p('chat', 'POST', /^\/conversations\/[^/]+\/messages$/, undefined, {
    roles: ['BUYER', 'SELLER'],
  }),
  p(
    'chat',
    'POST',
    /^\/conversations\/[^/]+\/messages\/attachments$/,
    undefined,
    { roles: ['BUYER', 'SELLER'] },
  ),
  p(
    'chat',
    'GET',
    /^\/conversations\/[^/]+\/messages\/[^/]+\/attachments\/[^/]+$/,
    undefined,
    { roles: ['BUYER', 'SELLER'] },
  ),
  p('chat', 'POST', /^\/conversations\/[^/]+\/products$/, undefined, {
    roles: ['BUYER', 'SELLER'],
  }),
  p('chat', 'GET', /^\/conversations\/[^/]+\/calls\/ice-servers$/, undefined, {
    roles: ['BUYER', 'SELLER'],
  }),
  p('chat', 'POST', /^\/conversations\/[^/]+\/calls$/, undefined, {
    roles: ['BUYER', 'SELLER'],
  }),
  p('chat', 'GET', /^\/conversations\/[^/]+\/calls\/[^/]+$/, undefined, {
    roles: ['BUYER', 'SELLER'],
  }),
  p(
    'chat',
    'POST',
    /^\/conversations\/[^/]+\/calls\/[^/]+\/(accept|decline|cancel|end|signal)$/,
    undefined,
    { roles: ['BUYER', 'SELLER'] },
  ),
  p(
    'chat',
    'POST',
    /^\/conversations\/[^/]+\/(read|archive|close|reopen|block)$/,
    undefined,
    { roles: ['BUYER', 'SELLER'] },
  ),
  p('chat', 'DELETE', /^\/conversations\/[^/]+\/(archive|block)$/, undefined, {
    roles: ['BUYER', 'SELLER'],
  }),
  p('chat', 'PATCH', /^\/conversations\/[^/]+\/messages\/[^/]+$/, undefined, {
    roles: ['BUYER', 'SELLER'],
  }),
  p('chat', 'DELETE', /^\/conversations\/[^/]+\/messages\/[^/]+$/, undefined, {
    roles: ['BUYER', 'SELLER'],
  }),

  p('auction', 'GET', /^\/auctions$/, undefined, { anonymous: true }),
  p('auction', 'GET', /^\/auctions\/[^/]+$/, ['AUCTION.VIEW'], {
    optionalAuth: true,
  }),
  p('auction', 'POST', /^\/auctions$/, ['AUCTION.CREATE']),
  p('auction', 'POST', /^\/auctions\/[^/]+\/bids$/, ['AUCTION.BID']),
  p('auction', 'GET', /^\/auctions\/[^/]+\/deposit$/, ['AUCTION.BID']),
  p('auction', 'POST', /^\/auctions\/[^/]+\/deposit$/, ['AUCTION.BID']),
  p('auction', 'GET', /^\/auctions\/[^/]+\/bids$/, ['AUCTION.VIEW'], {
    optionalAuth: true,
  }),
  p('auction', 'PUT', /^\/auctions\/[^/]+$/, ['AUCTION.UPDATE']),
  p('auction', 'POST', /^\/auctions\/[^/]+\/cancel$/, ['AUCTION.CANCEL']),
  p('auction', 'POST', /^\/auctions\/[^/]+\/admin-cancel$/, [
    'AUCTION.ADMIN_CANCEL',
  ]),
  p('auction', 'POST', /^\/auctions\/[^/]+\/invitations$/, ['AUCTION.UPDATE']),
  p('auction', 'POST', /^\/auctions\/[^/]+\/invitations\/[^/]+\/remove$/, [
    'AUCTION.UPDATE',
  ]),

  // Commerce: expose only routes backed by current controllers.
  p('commerce', 'GET', /^\/health$/, undefined, { anonymous: true }),
  p('commerce', 'GET', /^\/me\/wallet$/),
  p('commerce', 'POST', /^\/wallet\/top-up-intents$/),
  // Seller endpoints are scoped to the authenticated seller in Commerce. The
  // Gateway adds the SELLER role check before forwarding.
  p(
    'commerce',
    'GET',
    /^\/seller\/dashboard\/(summary|sales|orders|recent-orders|top-products|low-stock)$/,
    undefined,
    { roles: ['SELLER'] },
  ),
  p('commerce', 'GET', /^\/seller\/inventory$/, undefined, {
    roles: ['SELLER'],
  }),
  p('commerce', 'GET', /^\/seller\/orders\/statistics$/, undefined, {
    roles: ['SELLER'],
  }),
  p('commerce', 'GET', /^\/seller\/orders$/, undefined, { roles: ['SELLER'] }),
  p(
    'commerce',
    'GET',
    /^\/seller\/orders\/[^/]+\/(payment|invoices)$/,
    undefined,
    { roles: ['SELLER'] },
  ),
  p('commerce', 'GET', /^\/seller\/orders\/[^/]+$/, undefined, {
    roles: ['SELLER'],
  }),
  p('commerce', 'GET', /^\/cart$/, ['CART.VIEW', 'CART.CREATE'], {
    optionalAuth: true,
  }),
  p('commerce', 'POST', /^\/cart\/items$/, ['CART.UPDATE'], {
    optionalAuth: true,
  }),
  p('commerce', 'PATCH', /^\/cart\/items\/[^/]+$/, ['CART.UPDATE'], {
    optionalAuth: true,
  }),
  p('commerce', 'DELETE', /^\/cart\/items\/[^/]+$/, ['CART.REMOVE_ITEM'], {
    optionalAuth: true,
  }),
  p('commerce', 'POST', /^\/cart\/merge$/, ['CART.UPDATE']),
  p('commerce', 'POST', /^\/checkout\/[^/]+\/cancel$/, ['CHECKOUT.START']),
  p('commerce', 'GET', /^\/checkout\/[^/]+$/, ['CHECKOUT.START']),
  p('commerce', 'POST', /^\/checkout\/[^/]+\/confirm$/, ['CHECKOUT.START']),
  p('commerce', 'POST', /^\/checkout\/quote$/, ['CHECKOUT.START']),
  p('commerce', 'POST', /^\/auction-orders\/[^/]+\/address$/, [
    'CHECKOUT.START',
  ]),
  p('commerce', 'POST', /^\/promotions$/, ['PROMOTION.MANAGE']),
  p('commerce', 'GET', /^\/promotions$/, ['PROMOTION.MANAGE']),
  p('commerce', 'GET', /^\/vouchers$/, undefined, { anonymous: true }),
  p('commerce', 'GET', /^\/promotions\/[^/]+$/, ['PROMOTION.MANAGE']),
  p('commerce', 'PATCH', /^\/promotions\/[^/]+$/, ['PROMOTION.MANAGE']),
  p('commerce', 'DELETE', /^\/promotions\/[^/]+$/, ['PROMOTION.MANAGE']),
  // PayOS verifies its signed webhook payload in Commerce.
  p('commerce', 'POST', /^\/payments\/webhooks\/[^/]+$/, undefined, {
    anonymous: true,
  }),
  // VNPay browser return and server IPN callbacks authenticate via VNPay HMAC-SHA512 query signature.
  p('commerce', 'GET', /^\/payments\/vnpay\/(return|ipn)$/, undefined, {
    anonymous: true,
  }),

  p('commerce', 'GET', /^\/admin\/orders$/, ['ORDER.VIEW']),
  p('commerce', 'GET', /^\/admin\/orders\/[^/]+$/, ['ORDER.VIEW']),
  p('commerce', 'PATCH', /^\/admin\/orders\/[^/]+\/status$/, ['ORDER.VIEW']),
  p('commerce', 'POST', /^\/admin\/orders\/[^/]+\/cancel$/, ['ORDER.CANCEL']),
  p('commerce', 'POST', /^\/admin\/orders\/[^/]+\/refunds$/, ['ORDER.REFUND']),
  p('commerce', 'POST', /^\/orders\/[^/]+\/payment-intents$/, ['ORDER.VIEW']),
  // The mock completion endpoint is owner-scoped in Commerce and is available
  // only in non-production configurations; keep the same order-view privilege.
  p('commerce', 'GET', /^\/orders$/, ['ORDER.LIST']),
  p('commerce', 'GET', /^\/orders\/[^/]+$/, ['ORDER.VIEW']),
  p('commerce', 'GET', /^\/orders\/[^/]+\/status-history$/, ['ORDER.VIEW']),
  p('commerce', 'GET', /^\/orders\/[^/]+\/payment-status$/, ['ORDER.VIEW']),
  p('fulfillment', 'GET', /^\/shipments$/, ['SHIPPING.VIEW_SHIPMENT'], {
    roles: ['ADMIN', 'SELLER', 'SUPPORT_STAFF'],
  }),
  p('fulfillment', 'GET', /^\/shipments\/[^/]+$/, ['SHIPPING.VIEW_SHIPMENT'], {
    roles: ['ADMIN', 'SELLER', 'SUPPORT_STAFF'],
  }),
  p(
    'fulfillment',
    'GET',
    /^\/shipments\/[^/]+\/events$/,
    ['SHIPPING.VIEW_SHIPMENT'],
    { roles: ['ADMIN', 'SELLER', 'SUPPORT_STAFF'] },
  ),
  p('fulfillment', 'POST', /^\/shipments$/, ['SHIPPING.CREATE_SHIPMENT'], {
    roles: ['ADMIN', 'SUPPORT_STAFF'],
  }),
  p(
    'fulfillment',
    'POST',
    /^\/shipments\/[^/]+\/status$/,
    ['SHIPPING.UPDATE_STATUS'],
    { roles: ['ADMIN', 'SUPPORT_STAFF'] },
  ),
  p('fulfillment', 'POST', /^\/shipping\/quotes$/, ['SHIPPING.QUOTE']),
  p('commerce', 'POST', /^\/payments\/[^/]+\/mock\/complete$/, ['ORDER.VIEW']),
  p('commerce', 'POST', /^\/orders\/[^/]+\/cancel$/, ['ORDER.CANCEL']),
  p('commerce', 'POST', /^\/orders\/[^/]+\/refunds$/, ['ORDER.REFUND']),
  p('commerce', 'POST', /^\/orders\/[^/]+\/invoices$/, ['ORDER.VIEW']),
  p('commerce', 'GET', /^\/orders\/[^/]+\/invoices$/, ['ORDER.VIEW']),
  p('commerce', 'GET', /^\/invoices\/[^/]+$/, ['ORDER.VIEW']),
  // Commerce binds this segment as a string `orderCode`. Match the route shape here
  // and leave positive-safe-integer validation to the owning Commerce controller.
  p('commerce', 'GET', /^\/payments\/[^/]+$/, ['ORDER.VIEW']),
  p('commerce', 'POST', /^\/payments\/[^/]+\/cancel$/, ['ORDER.VIEW']),
  p('commerce', 'POST', /^\/invoices\/[^/]+\/retry$/, ['ORDER.VIEW']),
  // Signed invoice URLs may be downloaded without a Bearer token; when a token
  // is present the Gateway still validates it and enforces ORDER.VIEW.
  // Commerce verifies the expires/signature pair for anonymous requests.
  p('commerce', 'GET', /^\/invoices\/[^/]+\/download$/, ['ORDER.VIEW'], {
    optionalAuth: true,
  }),

  // Reporting: admin reports require REPORT.VIEW; seller reports are scoped
  // to the authenticated seller and additionally require the SELLER role.
  p(
    'reporting',
    'GET',
    /^\/seller\/reports\/(summary|sales|orders|top-products|inventory|auctions)$/,
    undefined,
    { roles: ['SELLER'] },
  ),
  p('reporting', 'POST', /^\/seller\/reports\/exports$/, undefined, {
    roles: ['SELLER'],
  }),
  p('reporting', 'GET', /^\/seller\/reports\/exports\/[^/]+$/, undefined, {
    roles: ['SELLER'],
  }),
  // Unlike the signed, bearer-free generic download URL, this controller
  // requires an authenticated seller and checks export ownership upstream.
  p(
    'reporting',
    'GET',
    /^\/seller\/reports\/exports\/[^/]+\/download$/,
    undefined,
    {
      roles: ['SELLER'],
    },
  ),
  p('reporting', 'GET', /^\/reports\/kpis$/, ['REPORT.VIEW']),
  p('reporting', 'GET', /^\/reports\/freshness$/, ['REPORT.VIEW']),
  p('reporting', 'GET', /^\/admin\/reports\/overview$/, ['REPORT.VIEW']),
  p('reporting', 'GET', /^\/admin\/reports\/daily$/, ['REPORT.VIEW']),
  p('reporting', 'GET', /^\/admin\/reports\/events$/, ['REPORT.VIEW']),
  p('reporting', 'POST', /^\/reports\/exports$/, ['REPORT.VIEW']),
  p('reporting', 'GET', /^\/reports\/exports$/, ['REPORT.VIEW']),
  p('reporting', 'GET', /^\/reports\/exports\/[^/]+$/, ['REPORT.VIEW']),
  // Export download is protected by the expiring signed query token in Reporting, not a user Bearer token.
  p('reporting', 'GET', /^\/reports\/exports\/[^/]+\/download$/, undefined, {
    anonymous: true,
  }),
];
