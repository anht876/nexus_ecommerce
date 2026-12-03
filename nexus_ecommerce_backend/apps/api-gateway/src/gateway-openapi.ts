import type {
  GatewayRoutePolicy,
  GatewayServiceName,
} from './gateway.types.js';
import {
  GATEWAY_DIRECT_PREFIXES,
  GATEWAY_ROUTE_POLICIES,
  GATEWAY_SERVICE_ALIASES,
} from './gateway-routes.js';

const DIRECT_PREFIXES = GATEWAY_DIRECT_PREFIXES;

const SERVICE_ALIASES = GATEWAY_SERVICE_ALIASES;

const IMPLEMENTED_IDENTITY_PATHS = [
  /^\/(auth\/(register|login|refresh|logout|forgot-password|reset-password))$/,
  /^\/(me|me\/addresses|me\/password|me\/sessions|me\/active-mode)$/,
  /^\/me\/addresses\/[^/]+$/,
  /^\/me\/sessions\/[^/]+$/,
  /^\/me\/seller-upgrade-requests(?:\/[^/]+\/cancel)?$/,
  /^\/admin\/users(?:\/[^/]+(?:\/(update|password|roles|reputation|penalties|reputation-adjustments))?)?$/,
  /^\/admin\/roles(?:\/[^/]+)?$/,
  /^\/admin\/privileges$/,
  /^\/admin\/system\/configs(?:\/[^/]+)?$/,
  /^\/admin\/audit-logs$/,
  /^\/admin\/system\/health$/,
  /^\/admin\/seller-upgrade-requests(?:\/[^/]+(?:\/(approve|reject))?)?$/,
  /^\/admin\/ratings\/[^/]+\/disputes$/,
  /^\/admin\/reputation-disputes\/[^/]+\/resolve$/,
  /^\/users\/[^/]+\/reputation(?:\/(history|badges|eligibility|privileges))?$/,
  /^\/users\/[^/]+\/ratings$/,
  /^\/transactions\/[^/]+\/[^/]+\/ratings$/,
];

function currentSourceStatus(
  service: GatewayServiceName,
  method: string,
  logicalPath: string,
): {
  code: 'implemented' | 'partial' | 'smoke-only' | 'policy-only';
  label: string;
} {
  if (service === 'identity' && logicalPath === '/auth/forgot-password') {
    return {
      code: 'partial',
      label:
        'Identity persists an encrypted PasswordResetRequested outbox event. Notification has SendGrid delivery, but the shared event contract, Identity outbox publisher and Notification handler for this request are not wired; no reset email is sent yet.',
    };
  }

  const matchablePath = logicalPath.replace(/\{[^}]+\}/g, 'route-id');

  if (service === 'identity') {
    const isImplemented = IMPLEMENTED_IDENTITY_PATHS.some((pattern) =>
      pattern.test(matchablePath),
    );
    return isImplemented
      ? {
          code: 'implemented',
          label: 'Implemented in the current Identity source.',
        }
      : {
          code: 'policy-only',
          label:
            'Gateway policy is configured; verify this operation against Identity controllers.',
        };
  }

  if (service === 'chat') {
    const implemented =
      logicalPath === '/conversations' ||
      logicalPath === '/conversations/unread-count' ||
      /^\/conversations\/[^/]+$/.test(matchablePath) ||
      /^\/conversations\/[^/]+\/(presence|products|read|archive|close|reopen|block)$/.test(
        matchablePath,
      ) ||
      /^\/conversations\/[^/]+\/messages$/.test(matchablePath) ||
      /^\/conversations\/[^/]+\/messages\/attachments$/.test(matchablePath) ||
      /^\/conversations\/[^/]+\/messages\/[^/]+$/.test(matchablePath) ||
      /^\/conversations\/[^/]+\/messages\/[^/]+\/attachments\/[^/]+$/.test(
        matchablePath,
      ) ||
      /^\/conversations\/[^/]+\/calls(?:\/ice-servers|\/[^/]+(?:\/(accept|decline|cancel|end|signal))?)?$/.test(
        matchablePath,
      );
    if (implemented) {
      return {
        code: 'implemented',
        label:
          'Implemented by Chat Service. Conversation membership is checked on every operation; attachments are privately stored, product cards validate Catalog ownership, presence is queried from Gateway, and voice calls use participant-count-gated WebRTC signaling.',
      };
    }
  }

  if (service === 'catalog') {
    const implemented =
      logicalPath === '/products' ||
      logicalPath === '/products/mine' ||
      /^\/products\/[^/]+$/.test(matchablePath) ||
      /^\/products\/[^/]+\/(status|images|skus)(\/[^/]+)?$/.test(
        matchablePath,
      ) ||
      logicalPath === '/categories' ||
      /^\/categories\/[^/]+$/.test(matchablePath) ||
      logicalPath === '/skus/verify' ||
      logicalPath === '/search/products' ||
      logicalPath === '/discovery/products';
    if (implemented) {
      return {
        code: 'implemented',
        label:
          logicalPath === '/products/mine'
            ? 'Implemented seller-owned product listing; requires the PRODUCT.LIST privilege.'
            : 'Implemented by a current Catalog controller. Public catalogue/search reads and SKU verification are unauthenticated; write operations require the listed Identity privilege.',
      };
    }
  }

  if (method === 'GET' && logicalPath === '/') {
    return {
      code: 'smoke-only',
      label:
        'Only the upstream root smoke endpoint exists in the current source; it returns a Hello World response, not the business API.',
    };
  }

  if (service === 'auction') {
    const implemented =
      logicalPath === '/auctions' ||
      /^\/auctions\/[^/]+$/.test(logicalPath) ||
      /^\/auctions\/[^/]+\/bids$/.test(logicalPath) ||
      /^\/auctions\/[^/]+\/deposit$/.test(logicalPath) ||
      /^\/auctions\/[^/]+\/(cancel|admin-cancel)$/.test(logicalPath) ||
      /^\/auctions\/[^/]+\/invitations(?:\/[^/]+\/remove)?$/.test(logicalPath);
    if (implemented) {
      return {
        code: 'implemented',
        label:
          'Implemented by the current AuctionServiceController. Guest listing is public; detail and bid history allow guests but validate supplied Bearer tokens; mutations require the matching AUCTION privilege.',
      };
    }
  }

  if (service === 'fulfillment') {
    const implemented =
      logicalPath === '/admin/inventory/adjustments' ||
      logicalPath === '/inventory/balances' ||
      /^\/inventory\/skus\/[^/]+$/.test(logicalPath) ||
      logicalPath === '/inventory/movements' ||
      logicalPath === '/shipments' ||
      /^\/shipments\/[^/]+$/.test(logicalPath) ||
      /^\/shipments\/[^/]+\/events$/.test(logicalPath) ||
      /^\/shipments\/[^/]+\/status$/.test(logicalPath) ||
      logicalPath === '/shipping/quotes' ||
      /^\/internal\/shipping\/orders\/[^/]+$/.test(logicalPath);
    if (implemented)
      return {
        code: 'implemented',
        label:
          'Implemented by a current Fulfillment controller; shipment mutations require SHIPPING.CREATE_SHIPMENT or SHIPPING.UPDATE_STATUS, while inventory access requires SHIPPING.MANUAL_OVERRIDE.',
      };
  }

  if (service === 'notification') {
    const implemented =
      logicalPath === '/notification-preferences' ||
      logicalPath === '/event-logs' ||
      /^\/event-logs\/[^/]+$/.test(logicalPath) ||
      logicalPath === '/device-tokens' ||
      /^\/device-tokens\/[^/]+$/.test(logicalPath) ||
      logicalPath === '/notifications' ||
      logicalPath === '/notifications/unread-count' ||
      /^\/notifications\/[^/]+\/read$/.test(logicalPath) ||
      logicalPath === '/notifications/read-all' ||
      logicalPath === '/webhooks/sendgrid' ||
      logicalPath === '/broker/health' ||
      logicalPath === '/broker/metrics';
    if (implemented)
      return {
        code: 'implemented',
        label:
          logicalPath === '/webhooks/sendgrid'
            ? 'Implemented SendGrid webhook. Gateway permits the provider callback without a user JWT; Notification verifies the ECDSA signature over the raw request body.'
            : logicalPath.startsWith('/broker/')
              ? 'Implemented broker diagnostics protected by the SYSTEM.HEALTH.VIEW privilege.'
              : 'Implemented by a current Notification controller; user-facing APIs require the mapped Identity privilege.',
      };
  }

  if (service === 'commerce') {
    const implemented =
      /^\/seller\/orders(?:\/(statistics|[^/]+(?:\/(payment|invoices))?))?$/.test(
        logicalPath,
      ) ||
      logicalPath === '/health' ||
      logicalPath === '/cart' ||
      logicalPath === '/cart/items' ||
      /^\/cart\/items\/[^/]+$/.test(logicalPath) ||
      logicalPath === '/cart/merge' ||
      /^\/checkout\/[^/]+$/.test(logicalPath) ||
      /^\/checkout\/[^/]+\/(confirm|cancel)$/.test(logicalPath) ||
      /^\/auction-orders\/[^/]+\/address$/.test(logicalPath) ||
      logicalPath === '/checkout/quote' ||
      logicalPath === '/promotions' ||
      logicalPath === '/vouchers' ||
      /^\/promotions\/[^/]+$/.test(logicalPath) ||
      logicalPath === '/orders' ||
      /^\/orders\/[^/]+$/.test(logicalPath) ||
      logicalPath === '/shipping/quotes' ||
      /^\/orders\/[^/]+\/(status-history|payment-status|payment-intents|cancel|refunds|invoices)$/.test(
        logicalPath,
      ) ||
      /^\/payments\/[^/]+$/.test(logicalPath) ||
      /^\/payments\/[^/]+\/cancel$/.test(logicalPath) ||
      /^\/payments\/[^/]+\/mock\/complete$/.test(logicalPath) ||
      /^\/invoices\/[^/]+(\/retry|\/download)?$/.test(logicalPath) ||
      /^\/payments\/webhooks\/[^/]+$/.test(logicalPath) ||
      /^\/payments\/vnpay\/(return|ipn)$/.test(logicalPath);
    if (implemented)
      return {
        code: 'implemented',
        label: 'Implemented by a current Commerce controller.',
      };
  }

  if (service === 'reporting') {
    const implemented =
      /^\/seller\/reports\/(summary|sales|orders|top-products|inventory|auctions|exports(?:\/[^/]+(?:\/download)?)?)$/.test(
        logicalPath,
      ) ||
      /^\/reports\/(kpis|freshness)$/.test(logicalPath) ||
      /^\/admin\/reports\/(overview|daily|events)$/.test(logicalPath) ||
      /^\/reports\/exports(?:\/[^/]+(?:\/download)?)?$/.test(logicalPath);
    if (implemented)
      return {
        code: 'implemented',
        label: 'Implemented by a current Reporting controller.',
      };
  }

  return {
    code: 'policy-only',
    label:
      'Gateway authorization/route policy exists, but this business endpoint is not implemented by the current upstream source. A Try it out call may return upstream 404.',
  };
}

/** Expands the limited regular-expression syntax used by gateway-routes.ts into testable OpenAPI paths. */
export function regexToOpenApiPaths(pattern: RegExp): string[] {
  let expressions = [pattern.source.replace(/^\^/, '').replace(/\$$/, '')];
  let safetyCounter = 0;

  while (safetyCounter++ < 100) {
    let changed = false;
    const next: string[] = [];
    for (const expression of expressions) {
      // All current route groups are simple alternatives or optional non-capturing groups.
      const groupMatch = /\((\?:)?([^()]*)\)(\?)?/.exec(expression);
      if (groupMatch && groupMatch.index !== undefined) {
        const [whole, _nonCapture, body, optionalMark] = groupMatch;
        const prefix = expression.slice(0, groupMatch.index);
        const suffix = expression.slice(groupMatch.index + whole.length);
        const variants = body.split('|');
        if (optionalMark) variants.push('');
        for (const variant of variants)
          next.push(`${prefix}${variant}${suffix}`);
        changed = true;
      } else {
        const optionalCharacterMatch = /([A-Za-z0-9_-])\?/.exec(expression);
        if (
          optionalCharacterMatch &&
          optionalCharacterMatch.index !== undefined
        ) {
          const index = optionalCharacterMatch.index;
          const prefix = expression.slice(0, index);
          const character = optionalCharacterMatch[1];
          const suffix = expression.slice(
            index + optionalCharacterMatch[0].length,
          );
          next.push(`${prefix}${character}${suffix}`, `${prefix}${suffix}`);
          changed = true;
        } else {
          next.push(expression);
        }
      }
    }
    expressions = [...new Set(next)];
    if (!changed) break;
  }

  return [
    ...new Set(
      expressions.map((expression) => {
        let value = expression
          .replace(/\\\//g, '/')
          .replace(/\[\^\/\]\+/g, '{id}')
          .replace(/\.\*/g, '{path}')
          .replace(/\\([.\-])/g, '$1');
        let id = 0;
        value = value.replace(/\{id\}/g, () => {
          id += 1;
          return id === 1 ? '{id}' : `{id${id}}`;
        });
        // Commerce names this route parameter `orderCode`, not a database ID.
        if (value === '/payments/{id}' || value === '/payments/{id}/cancel') {
          value = value.replace('{id}', '{orderCode}');
        }
        // Keep the provider parameter name aligned with the Commerce controller contract.
        if (value === '/payments/webhooks/{id}')
          value = '/payments/webhooks/{provider}';
        return value === '' ? '/' : value.startsWith('/') ? value : `/${value}`;
      }),
    ),
  ].sort();
}

function canonicalOpenApiPathsForPolicy(
  policy: GatewayRoutePolicy,
  logicalPath: string,
): string[] {
  // Swagger is the frontend-facing contract: show only the stable, unprefixed public
  // route when this service has a direct namespace. Do not generate a duplicate
  // /{service}/... operation for the same method and logical path.
  // Chat has no unprefixed namespace: its explicit and stable public contract is
  // /api/v1/chat/*, so document that service alias as the canonical path.
  if (policy.service === 'chat') {
    return [`/api/v1/chat${logicalPath === '/' ? '' : logicalPath}`];
  }
  const hasCanonicalDirectPath =
    logicalPath !== '/' &&
    DIRECT_PREFIXES[policy.service].some(
      (prefix) =>
        logicalPath === prefix || logicalPath.startsWith(`${prefix}/`),
    );
  return hasCanonicalDirectPath ? [`/api/v1${logicalPath}`] : [];
}

function openApiPathsForPolicy(
  policy: GatewayRoutePolicy,
  logicalPath: string,
): string[] {
  // This full list is used by diagnostics so it can still report legacy service aliases
  // supported by the runtime Gateway, even though Swagger documents canonical paths only.
  const canonical = canonicalOpenApiPathsForPolicy(policy, logicalPath);
  const aliases = SERVICE_ALIASES[policy.service];
  const serviceAliases = aliases.map(
    (alias) => `/api/v1/${alias}${logicalPath === '/' ? '' : logicalPath}`,
  );
  return [...new Set([...canonical, ...serviceAliases])];
}

function requestBodyExample(path: string, method: string): unknown {
  const logical = path
    .replace(/^\/api\/v1\//, '/')
    .replace(/^\/(identity|catalog|commerce|reporting)\//, '/')
    .replace(/\{[^}]+\}/g, 'route-id');
  if (method === 'post' && logical === '/shipments')
    return {
      orderId: 'ORDER-DEMO-000001',
      warehouseId: '00000000-0000-4000-8000-000000000001',
      carrier: 'GHN',
      serviceType: 'STANDARD',
      shippingFee: 30000,
      address: {
        recipientName: 'Nguyen Van An',
        phone: '0912345678',
        addressLine1: '123 Le Loi Street',
        city: 'Ho Chi Minh City',
        countryCode: 'VN',
      },
      parcel: { itemCount: 1, weightGrams: 1000 },
    };
  if (method === 'post' && /\/shipments\/[^/]+\/status$/.test(logical))
    return {
      carrierEventId: 'carrier-event-demo-001',
      externalStatus: 'IN_TRANSIT',
      occurredAt: '2026-11-25T10:00:00.000Z',
      rawPayload: { status: 'IN_TRANSIT' },
    };
  if (method === 'post' && logical === '/chat/conversations')
    return { participantId: '22222222-2222-4222-b222-222222222222' };
  if (
    method === 'post' &&
    /^\/chat\/conversations\/[^/]+\/messages$/.test(logical)
  )
    return {
      content: 'Xin chào, sản phẩm này còn hàng không?',
      clientMessageId: 'web-demo-message-001',
      messageType: 'TEXT',
    };
  if (
    method === 'post' &&
    /^\/chat\/conversations\/[^/]+\/products$/.test(logical)
  )
    return {
      productId: '30000000-0000-4000-8000-000000000001',
      content: 'Mình muốn tư vấn sản phẩm này.',
      clientMessageId: 'product-share-demo-001',
    };
  if (
    method === 'post' &&
    /^\/chat\/conversations\/[^/]+\/calls\/[^/]+\/signal$/.test(logical)
  )
    return {
      signalType: 'OFFER',
      payload: {
        type: 'offer',
        sdp: 'REPLACE_WITH_WEBRTC_SESSION_DESCRIPTION',
      },
    };
  if (
    method === 'patch' &&
    /^\/chat\/conversations\/[^/]+\/messages\/[^/]+$/.test(logical)
  )
    return { content: 'Nội dung tin nhắn đã chỉnh sửa.' };
  if (method === 'post' && logical.endsWith('/auth/register'))
    return {
      email: 'gateway.tryout.20261112@nexus.local',
      phone: '0919000999',
      fullName: 'Nguyen Van An',
      identityNumber: '079099912345',
      gender: 'UNSPECIFIED',
      address: 'Ho Chi Minh City, Vietnam',
      dateOfBirth: '2000-05-20',
      password: 'NexusUser123',
    };
  if (method === 'post' && logical.endsWith('/auth/login'))
    return {
      username: 'demo.buyer01@nexus.local',
      password: 'NexusUser123',
    };
  if (method === 'post' && logical.endsWith('/auth/logout'))
    return { refreshToken: 'PASTE_REFRESH_TOKEN_HERE_REPLACE_WITH_REAL_TOKEN' };
  if (method === 'post' && logical.endsWith('/auth/refresh'))
    return { refreshToken: 'PASTE_REFRESH_TOKEN_HERE_REPLACE_WITH_REAL_TOKEN' };
  if (method === 'post' && logical.endsWith('/auth/forgot-password'))
    return { email: 'demo.buyer01@nexus.local' };
  if (method === 'post' && logical.endsWith('/auth/reset-password'))
    return {
      email: 'demo.buyer01@nexus.local',
      resetToken: 'PASTE_REAL_ONE_TIME_RESET_TOKEN_HERE',
      newPassword: 'NewNexus123',
    };
  if (method === 'post' && logical === '/auctions')
    return {
      productId: '20000000-0000-4000-8000-000000000001',
      skuId: '30000000-0000-4000-8000-000000000001',
      startingPrice: '100000.00',
      bidIncrement: '1000.00',
      startAt: '2026-12-01T10:00:00.000Z',
      endAt: '2026-12-01T12:00:00.000Z',
      visibility: 'PUBLIC',
    };
  if (method === 'post' && /\/auctions\/[^/]+\/bids$/.test(logical))
    return { amount: '115000.00' };
  if (method === 'put' && /\/auctions\/[^/]+$/.test(logical))
    return {
      startingPrice: '105000.00',
      bidIncrement: '1500.00',
      visibility: 'PUBLIC',
    };
  if (method === 'post' && /\/auctions\/[^/]+\/invitations$/.test(logical))
    return { userIds: ['10000000-0000-4000-8000-000000000001'] };
  if (method === 'post' && logical === '/skus/verify')
    return { skuIds: ['33333333-3333-4333-8333-333333333331'] };
  if (method === 'post' && logical === '/products')
    return {
      name: 'Demo product',
      description: 'Product description',
      categoryId: '22222222-2222-4222-8222-222222222222',
      brand: 'Nexus',
      skus: [
        {
          skuCode: 'DEMO-SKU-001',
          price: 125000,
          attributes: { color: 'Black' },
        },
      ],
    };
  if (method === 'post' && /\/products\/[^/]+\/status$/.test(logical))
    return { newStatus: 'ACTIVE', reason: 'Reviewed and ready for sale' };
  if (method === 'post' && /\/products\/[^/]+\/images$/.test(logical))
    return {
      url: 'https://cdn.nexus.vn/products/demo.webp',
      altText: 'Demo product',
      sortOrder: 0,
      isPrimary: true,
      mimeType: 'image/webp',
      sizeBytes: 102400,
    };
  if (method === 'post' && /\/products\/[^/]+\/skus$/.test(logical))
    return {
      skuCode: 'DEMO-SKU-002',
      price: 125000,
      attributes: { color: 'Black' },
    };
  if (method === 'patch' && /\/products\/[^/]+\/skus\/[^/]+$/.test(logical))
    return { price: 119000, attributes: { color: 'Black' } };
  if (method === 'patch' && /\/products\/[^/]+\/images\/[^/]+$/.test(logical))
    return { altText: 'Updated product image', sortOrder: 1, isPrimary: false };
  if (method === 'patch' && /\/products\/[^/]+$/.test(logical))
    return {
      name: 'Updated demo product',
      description: 'Updated product description.',
      brand: 'Nexus',
    };
  if (method === 'post' && logical === '/categories')
    return {
      name: 'Smartphones',
      slug: 'smartphones',
      description: 'Smartphones',
      sortOrder: 0,
    };
  if (method === 'patch' && /\/categories\/[^/]+$/.test(logical))
    return {
      name: 'Mobile Phones',
      description: 'Mobile phones and accessories.',
    };
  if (method === 'post' && /\/payments\/webhooks\/[^/]+$/.test(logical))
    return {
      vnp_Version: '2.1.0',
      vnp_Command: 'pay',
      vnp_TmnCode: 'CGXZLS0Z',
      vnp_TxnRef: '11111111_1794480000',
      vnp_Amount: '12500000',
      vnp_OrderInfo: 'Pay Nexus order 11111111',
      vnp_ResponseCode: '00',
      vnp_TransactionStatus: '00',
      vnp_TransactionNo: '15000001',
      vnp_SecureHash: 'PASTE_VNPAY_SECURE_HASH_HERE',
      orderId: '11111111-1111-4111-8111-111111111111',
    };
  if (method === 'post' && logical === '/webhooks/sendgrid')
    return [
      {
        event: 'delivered',
        sg_event_id: 'sendgrid-event-demo-001',
        sg_message_id: 'sendgrid-message-demo-001',
        email: 'buyer01@example.com',
        timestamp: 1794480000,
        status: 'delivered',
      },
    ];
  if (method === 'patch' && logical === '/me')
    return {
      fullName: 'Demo Buyer One',
      dateOfBirth: '1998-02-12',
      gender: 'MALE',
      address: 'Demo profile address 1, District 1, Ho Chi Minh City',
      email: 'demo.buyer01@nexus.local',
    };
  if (method === 'patch' && /\/admin\/users\/[^/]+(?:\/update)?$/.test(logical))
    return {
      fullName: 'Nguyen Van An',
      dateOfBirth: '2000-05-20',
      gender: 'UNSPECIFIED',
      address: 'Ho Chi Minh City, Vietnam',
      email: 'updated.user@example.com',
    };
  if (method === 'patch' && logical.endsWith('/me/password'))
    return { newPassword: 'NexusUser456' };
  if (method === 'patch' && /\/admin\/users\/[^/]+\/password$/.test(logical))
    return { newPassword: 'NexusUser456' };
  if (method === 'patch' && /\/admin\/system\/configs\/[^/]+$/.test(logical))
    return { configValue: true };
  if (method === 'put' && /\/admin\/users\/[^/]+\/roles$/.test(logical))
    return { roleIds: ['33333333-3333-4333-8333-333333333331'] };
  if (method === 'post' && logical.endsWith('/me/addresses'))
    return {
      label: 'Home',
      recipientName: 'Nguyen Van An',
      phone: '0912345678',
      addressLine1: '123 Le Loi Street',
      district: 'District 1',
      province: 'Ho Chi Minh City',
      countryCode: 'VN',
      isDefault: true,
    };
  if (method === 'patch' && /\/me\/addresses\//.test(logical))
    return {
      label: 'Home',
      recipientName: 'Nguyen Van An',
      phone: '0912345678',
      addressLine1: '123 Le Loi Street',
      province: 'Ho Chi Minh City',
      countryCode: 'VN',
    };
  if (method === 'patch' && logical.endsWith('/me/active-mode'))
    return { mode: 'BUYER' };
  if (method === 'post' && logical.endsWith('/me/seller-upgrade-requests'))
    return {
      shopName: 'Nexus Handmade Store',
      shopDescription: 'A demo store for handmade accessories.',
    };
  if (
    method === 'post' &&
    /\/transactions\/[^/]+\/[^/]+\/ratings$/.test(logical)
  )
    return { score: 5, comment: 'Great communication and fast payment.' };
  if (
    method === 'post' &&
    /\/admin\/seller-upgrade-requests\/[^/]+\/reject$/.test(logical)
  )
    return { reason: 'Please provide a clearer store description.' };
  if (
    method === 'post' &&
    /\/admin\/seller-upgrade-requests\/[^/]+\/approve$/.test(logical)
  )
    return {};
  if (method === 'post' && /\/admin\/users$/.test(logical))
    return {
      email: 'buyer02@nexus.local',
      phone: '0912345679',
      fullName: 'Nguyen Thi Binh',
      identityNumber: '079098001235',
      gender: 'FEMALE',
      address: 'Ho Chi Minh City, Vietnam',
      dateOfBirth: '2001-06-15',
      password: 'NexusUser123',
    };
  if (method === 'post' && /\/admin\/roles$/.test(logical))
    return {
      name: 'Content Moderator',
      code: 'CONTENT_MODERATOR',
      description: 'Moderates catalog content.',
      privileges: ['PRODUCT.VIEW', 'PRODUCT.LIST'],
    };
  if (method === 'patch' && /\/admin\/roles\/[^/]+$/.test(logical))
    return {
      name: 'Content Moderator',
      description: 'Moderates catalog content.',
      privileges: ['PRODUCT.VIEW', 'PRODUCT.LIST'],
    };
  if (method === 'post' && /\/admin\/users\/[^/]+\/penalties$/.test(logical))
    return {
      penaltyType: 'AUCTION_PAYMENT_TIMEOUT',
      reason: 'Winner did not pay within the required deadline.',
      scoreDelta: -10,
      restrictedActions: ['AUCTION.BID'],
    };
  if (
    method === 'post' &&
    /\/admin\/users\/[^/]+\/reputation-adjustments$/.test(logical)
  )
    return { delta: 5, reason: 'Adjustment after dispute review.' };
  if (method === 'post' && /\/admin\/ratings\/[^/]+\/disputes$/.test(logical))
    return { externalDisputeId: 'SUPPORT-CASE-12345' };
  if (
    method === 'post' &&
    /\/admin\/reputation-disputes\/[^/]+\/resolve$/.test(logical)
  )
    return {
      outcome: 'UPHELD',
      resolutionNote: 'Evidence reviewed by support staff.',
    };
  if (method === 'post' && logical === '/admin/inventory/adjustments')
    return {
      skuId: '33333333-3333-4333-8333-333333333331',
      warehouseId: '00000000-0000-4000-8000-000000000001',
      operation: 'INTAKE',
      quantity: 10,
      reason: 'Cycle-count correction: 10 units received from supplier PO-001',
      referenceType: 'MANUAL',
      referenceId: 'PO-001',
    };
  if (method === 'post' && logical === '/device-tokens')
    return {
      token: 'fcm_registration_token_example_0123456789abcdef',
      platform: 'ANDROID',
    };
  if (method === 'put' && logical === '/notification-preferences')
    return {
      preferences: [
        { type: 'AUCTION_ACTIVITY', channel: 'PUSH', enabled: true },
        { type: 'SHIPPING', channel: 'EMAIL', enabled: true },
      ],
    };
  if (method === 'post' && logical === '/orders/{orderId}/payment-intents')
    return { paymentMethod: 'CARD' };
  if (method === 'post' && logical === '/payments/{orderCode}/cancel')
    return { reason: 'Customer requested cancellation.' };
  if (method === 'post' && /\/orders\/[^/]+\/payment-intents$/.test(logical))
    return { paymentMethod: 'CARD' };
  if (method === 'post' && /\/payments\/[^/]+\/cancel$/.test(logical))
    return { reason: 'Customer requested cancellation.' };
  if (method === 'post' && /\/payments\/[^/]+\/mock\/complete$/.test(logical))
    return { status: 'SUCCEEDED' };
  if (method === 'post' && logical === '/checkout/quote') return {};
  if (method === 'post' && /\/orders\/[^/]+\/refunds$/.test(logical))
    return {
      amount: '50000',
      reasonCode: 'CUSTOMER_REQUEST',
      reason: 'Customer requested a partial refund.',
    };
  if (method === 'post' && /\/checkout\/[^/]+\/confirm$/.test(logical))
    return {
      address: {
        recipientName: 'Nguyen Van An',
        phone: '+84901234567',
        addressLine1: '12 Nguyen Hue Street',
        district: 'District 1',
        city: 'Ho Chi Minh City',
        postalCode: '700000',
        countryCode: 'VN',
      },
      paymentMethod: 'CARD',
    };
  if (method === 'post' && /^\/auction-orders\/[^/]+\/address$/.test(logical))
    return {
      address: {
        recipientName: 'Nguyen Van An',
        phone: '+84901234567',
        addressLine1: '12 Nguyen Hue Street',
        district: 'District 1',
        city: 'Ho Chi Minh City',
        postalCode: '700000',
        countryCode: 'VN',
      },
    };
  if (method === 'post' && logical === '/promotions')
    return {
      code: 'NEXUS10',
      description: '10% off selected eligible items.',
      discountType: 'PERCENT',
      discountValue: 1000,
      maximumDiscountAmount: '100000',
      minimumOrderAmount: '300000',
      usageLimit: 100,
      perUserLimit: 1,
      scope: 'PLATFORM',
      startsAt: '2026-11-01T00:00:00.000Z',
      endsAt: '2026-12-01T00:00:00.000Z',
      status: 'DRAFT',
    };
  if (method === 'patch' && /\/promotions\/[^/]+$/.test(logical))
    return {
      description: 'Updated promotion description.',
      discountValue: 1000,
      status: 'PAUSED',
    };
  if (method === 'post' && logical === '/reports/exports')
    return {
      jobType: 'DAILY_KPI',
      requestedBy: 'admin@nexus.local',
      fileFormat: 'CSV',
      parameters: {
        fromDate: '2026-11-01',
        toDate: '2026-11-07',
        timezone: 'Asia/Ho_Chi_Minh',
        dimensionType: 'OVERALL',
        dimensionValue: 'ALL',
        rowLimit: 5000,
      },
    };
  if (method === 'post' && logical.endsWith('/cart/items'))
    return { skuId: 'sku_01HXYZ0001', quantity: 2 };
  if (method === 'patch' && /\/cart\/items\//.test(logical))
    return { quantity: 3 };
  return {/* Replace with the DTO documented by the owning service. */};
}

/** Build an honest top-level/nested JSON schema from the example without
 * pretending that every displayed property is mandatory in the owning DTO. */
function schemaFromExample(value: unknown): Record<string, unknown> {
  if (Array.isArray(value)) {
    return {
      type: 'array',
      items: value.length
        ? schemaFromExample(value[0])
        : { type: 'object', additionalProperties: true },
    };
  }
  if (value !== null && typeof value === 'object') {
    const properties = Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [
        key,
        schemaFromExample(item),
      ]),
    );
    return { type: 'object', properties, additionalProperties: true };
  }
  if (typeof value === 'string') return { type: 'string' };
  if (typeof value === 'boolean') return { type: 'boolean' };
  if (typeof value === 'number') {
    return { type: Number.isInteger(value) ? 'integer' : 'number' };
  }
  return {};
}

function operationDescription(
  policy: GatewayRoutePolicy,
  logicalPath: string,
  path: string,
): string {
  const status = currentSourceStatus(
    policy.service,
    policy.method,
    logicalPath,
  );
  const policyText = policy.anonymous
    ? 'Authentication: public endpoint.'
    : policy.optionalAuth
      ? `Authentication: optional for guest requests; when Authorization is supplied, the live Identity session is checked and these privileges are enforced: ${(policy.permissions || []).join(', ')}.`
      : `Authentication: Bearer token required. ${policy.permissions?.length ? `Required privilege(s): ${policy.permissions.join(', ')}.` : ''} ${policy.roles?.length ? `Required role(s): ${policy.roles.join(', ')}.` : ''}`;
  const tryItOutNotes =
    policy.service === 'identity' && logicalPath === '/auth/login'
      ? 'Try it out: first run `npm run identity:seed:demo` in local development. The example uses `demo.buyer01@nexus.local`; set the password to the exact SEED_DEMO_PASSWORD value in the root .env (the local fallback is NexusUser123 only when that variable is unset). Use the returned accessToken with Authorize.'
      : policy.service === 'identity' && logicalPath === '/auth/forgot-password'
        ? 'Try it out limitation: the example email is a demo-seeded account. Identity currently persists the reset request outbox event, but the Notification delivery handler is not wired, so this request does not send an email or produce a usable emailed reset token.'
        : policy.service === 'identity' &&
            logicalPath === '/auth/reset-password'
          ? 'Try it out: replace the resetToken placeholder with a real, unused, unexpired one-time token. The current forgot-password integration does not deliver that token by email; a placeholder can never pass token verification.'
          : policy.service === 'identity' &&
              (logicalPath === '/auth/refresh' ||
                logicalPath === '/auth/logout')
            ? 'Try it out: replace the refreshToken placeholder with the refreshToken returned by a successful login or refresh response.'
            : policy.service === 'auction' &&
                /^\/auctions\/[^/]+\/bids$/.test(logicalPath)
              ? 'Try it out: provide a unique Idempotency-Key for this bid attempt. Reuse the same key only when retrying the exact same logical bid request.'
              : policy.service === 'auction' &&
                  policy.method === 'POST' &&
                  /^\/auctions\/[^/]+\/deposit$/.test(logicalPath)
                ? 'Try it out: provide a unique Idempotency-Key. Retrying the same request will not hold the wallet amount twice.'
                : policy.service === 'commerce' &&
                    /^\/payments\/[^/]+\/mock\/complete$/.test(logicalPath)
                  ? 'Development/test intended: Commerce must use PAYMENT_PROVIDER=mock and the payment ID must belong to the authenticated user. In production, the Commerce service blocks this unless ALLOW_MOCK_PAYMENT_COMPLETE=true is explicitly set. This endpoint is not a substitute for a real payment-provider callback.'
                  : policy.service === 'commerce' &&
                      /^\/invoices\/[^/]+\/download$/.test(logicalPath)
                    ? 'Download authentication: either provide a valid Bearer token with ORDER.VIEW, or omit Bearer and supply both expires and signature copied from the time-limited signed invoice URL. If a Bearer token is supplied, Gateway validates the live Identity session and enforces ORDER.VIEW; Commerce validates the signed query for anonymous downloads.'
                    : undefined;
  return [
    `Gateway route to ${policy.service}.`,
    policyText,
    `Current upstream status: ${status.label}`,
    tryItOutNotes,
    `Route path shown: ${path}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** Adds proxy policies to the Gateway's generated OpenAPI document so Swagger Try it out exercises port 3000. */
export function addGatewayProxyOperations(document: {
  paths: Record<string, unknown>;
  tags?: unknown[];
  components?: { securitySchemes?: Record<string, unknown> };
}): void {
  // Define the scheme here as well as in DocumentBuilder so generated proxy routes
  // can never reference a missing or differently named security component.
  document.components ??= {};
  document.components.securitySchemes ??= {};
  document.components.securitySchemes.bearer = {
    type: 'http',
    scheme: 'bearer',
    bearerFormat: 'JWT',
    description:
      'Paste the accessToken value only. Swagger adds the Bearer prefix automatically.',
  };

  const paths = document.paths as Record<string, Record<string, unknown>>;
  for (const policy of GATEWAY_ROUTE_POLICIES) {
    const logicalPaths = regexToOpenApiPaths(policy.path);
    for (const logicalPath of logicalPaths) {
      // Keep Swagger concise: alias endpoints remain routable at runtime but are not
      // repeated in the public OpenAPI document. Operations without a canonical direct
      // public path (such as service-root smoke endpoints) are intentionally omitted.
      for (const openApiPath of canonicalOpenApiPathsForPolicy(
        policy,
        logicalPath,
      )) {
        const method = policy.method.toLowerCase();
        if (!paths[openApiPath]) paths[openApiPath] = {};
        const pathItem = paths[openApiPath];
        if (pathItem[method]) continue;
        const params: Array<Record<string, unknown>> = [
          ...openApiPath.matchAll(/\{([^}]+)\}/g),
        ].map((match) => {
          const isPaymentOrderCode = openApiPath.startsWith(
            '/api/v1/payments/{orderCode}',
          );
          const isCartSku = openApiPath === '/api/v1/cart/items/{id}';
          const isTransactionType =
            openApiPath.startsWith('/api/v1/transactions/{id}/') &&
            match[1] === 'id';
          const isSystemConfig = openApiPath.startsWith(
            '/api/v1/admin/system/configs/',
          );
          const usesUuid =
            (match[1] === 'id' || match[1] === 'id2' || /Id$/.test(match[1])) &&
            !isCartSku &&
            !isPaymentOrderCode &&
            !isTransactionType &&
            !isSystemConfig;
          const description = isPaymentOrderCode
            ? 'PayOS orderCode returned by the Commerce payment-link flow; preserve it as a string.'
            : isCartSku
              ? 'Catalog SKU identifier/code; use a real SKU ID returned by Catalog.'
              : isTransactionType
                ? 'Transaction type accepted by Identity, for example ORDER or AUCTION.'
                : isSystemConfig
                  ? 'Exact configuration key returned by GET /api/v1/admin/system/configs.'
                  : 'Use the actual identifier returned by the owning service. A valid UUID example does not imply that the record exists in your database.';
          const example = isCartSku
            ? 'sku_01HXYZ0001'
            : isPaymentOrderCode
              ? '20261122000123'
              : isTransactionType
                ? 'ORDER'
                : isSystemConfig
                  ? 'ALLOW_SELF_REGISTRATION'
                  : openApiPath === '/api/v1/payments/webhooks/{provider}'
                    ? 'vnpay'
                    : 'replace-with-value';

          return {
            name: match[1],
            in: 'path',
            required: true,
            description,
            schema: {
              type: 'string',
              ...(usesUuid
                ? {
                    format: 'uuid',
                    example: '00000000-0000-4000-8000-000000000001',
                  }
                : { example }),
            },
          };
        });
        if (
          policy.service === 'commerce' &&
          policy.method === 'POST' &&
          /^\/orders\/[^/]+\/(payment-intents|cancel|refunds)$/.test(
            logicalPath,
          )
        ) {
          params.push({
            name: 'Idempotency-Key',
            in: 'header',
            required: true,
            description: 'Stable key for safely retrying this request.',
            schema: {
              type: 'string',
              example: 'nexus-demo-idempotency-key-0001',
            },
          });
        }
        if (
          policy.service === 'commerce' &&
          policy.method === 'POST' &&
          /^\/checkout\/(quote|create-order)$/.test(logicalPath)
        ) {
          params.push({
            name: 'Idempotency-Key',
            in: 'header',
            required: true,
            description: 'Stable key for idempotent checkout execution.',
            schema: {
              type: 'string',
              example: 'nexus-demo-idempotency-key-0001',
            },
          });
        }
        if (
          policy.service === 'auction' &&
          policy.method === 'POST' &&
          /^\/auctions\/[^/]+\/(bids|deposit)$/.test(logicalPath)
        ) {
          params.push({
            name: 'Idempotency-Key',
            in: 'header',
            required: true,
            description: 'Stable key to safely retry the same auction request.',
            schema: {
              type: 'string',
              example: 'c1a2b3d4-0000-4000-8000-000000000001',
            },
          });
        }
        if (policy.service === 'commerce' && logicalPath.startsWith('/cart')) {
          params.push({
            name: 'X-Guest-Cart-Token',
            in: 'header',
            required: false,
            description:
              'For guest carts, copy guestCartToken from the previous cart response and pass it on subsequent cart operations.',
            schema: { type: 'string', example: 'PASTE_GUEST_CART_TOKEN_HERE' },
          });
        }
        if (
          policy.service === 'catalog' &&
          policy.method === 'GET' &&
          logicalPath === '/products'
        ) {
          params.push(
            {
              name: 'search',
              in: 'query',
              required: false,
              schema: { type: 'string', example: 'phone' },
            },
            {
              name: 'categoryId',
              in: 'query',
              required: false,
              schema: { type: 'string', format: 'uuid' },
            },
            {
              name: 'brand',
              in: 'query',
              required: false,
              schema: { type: 'string', example: 'Apple' },
            },
            {
              name: 'status',
              in: 'query',
              required: false,
              schema: {
                type: 'string',
                enum: ['DRAFT', 'ACTIVE', 'INACTIVE', 'ARCHIVED'],
              },
            },
            {
              name: 'minPrice',
              in: 'query',
              required: false,
              schema: { type: 'number', minimum: 0, example: 1000000 },
            },
            {
              name: 'maxPrice',
              in: 'query',
              required: false,
              schema: { type: 'number', minimum: 0, example: 30000000 },
            },
            {
              name: 'page',
              in: 'query',
              required: false,
              schema: { type: 'integer', minimum: 1, default: 1 },
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              description: 'Page size requested by the caller.',
              schema: { type: 'integer', minimum: 1, default: 20 },
            },
          );
        }
        if (
          policy.service === 'catalog' &&
          policy.method === 'GET' &&
          logicalPath === '/categories'
        ) {
          params.push(
            {
              name: 'parentId',
              in: 'query',
              required: false,
              description: 'Parent category UUID or the literal root.',
              schema: { type: 'string', example: 'root' },
            },
            {
              name: 'search',
              in: 'query',
              required: false,
              schema: { type: 'string', example: 'phone' },
            },
            {
              name: 'sortBy',
              in: 'query',
              required: false,
              schema: {
                type: 'string',
                enum: ['name', 'sort_order', 'created_at'],
                default: 'sort_order',
              },
            },
            {
              name: 'sortDir',
              in: 'query',
              required: false,
              schema: { type: 'string', enum: ['ASC', 'DESC'], default: 'ASC' },
            },
            {
              name: 'page',
              in: 'query',
              required: false,
              schema: { type: 'integer', minimum: 1, default: 1 },
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              schema: { type: 'integer', minimum: 1, default: 50 },
            },
          );
        }
        if (
          policy.service === 'commerce' &&
          policy.method === 'GET' &&
          /^\/invoices\/[^/]+\/download$/.test(logicalPath)
        ) {
          params.push(
            {
              name: 'expires',
              in: 'query',
              required: false,
              description:
                'Unix expiry seconds from the signed invoice URL. Required together with signature when downloading without Bearer authentication.',
              schema: {
                type: 'string',
                example: 'PASTE_SIGNED_LINK_EXPIRY_HERE',
              },
            },
            {
              name: 'signature',
              in: 'query',
              required: false,
              description:
                'HMAC signature copied from the signed invoice URL. Required together with expires when downloading without Bearer authentication; a placeholder cannot verify.',
              schema: {
                type: 'string',
                example: 'PASTE_SIGNED_INVOICE_SIGNATURE_HERE',
              },
            },
          );
        }
        if (
          policy.service === 'commerce' &&
          policy.method === 'POST' &&
          /^\/payments\/webhooks\/[^/]+$/.test(logicalPath)
        ) {
          params.push(
            {
              name: 'X-Payment-Signature',
              in: 'header',
              required: true,
              description:
                'HMAC-SHA256 signature over <timestamp>.<exact raw request body>.',
              schema: {
                type: 'string',
                example: 'sha256=REPLACE_WITH_SIGNATURE',
              },
            },
            {
              name: 'X-Payment-Timestamp',
              in: 'header',
              required: true,
              description:
                'Unix timestamp; accepted only within a five-minute window.',
              schema: {
                type: 'string',
                example: 'REPLACE_WITH_CURRENT_UNIX_TIMESTAMP',
              },
            },
          );
        }
        if (
          policy.service === 'reporting' &&
          policy.method === 'GET' &&
          /^\/reports\/exports\/[^/]+\/download$/.test(logicalPath)
        ) {
          params.push({
            name: 'token',
            in: 'query',
            required: true,
            description:
              'Expiring signed download token returned by the export job; valid for 15 minutes.',
            schema: {
              type: 'string',
              example: 'PASTE_SIGNED_DOWNLOAD_TOKEN_HERE',
            },
          });
        }
        if (
          policy.service === 'notification' &&
          policy.method === 'POST' &&
          logicalPath === '/webhooks/sendgrid'
        ) {
          params.push(
            {
              name: 'X-Twilio-Email-Event-Webhook-Signature',
              in: 'header',
              required: true,
              schema: {
                type: 'string',
                example: 'PASTE_SENDGRID_ECDSA_SIGNATURE_HERE',
              },
            },
            {
              name: 'X-Twilio-Email-Event-Webhook-Timestamp',
              in: 'header',
              required: true,
              schema: {
                type: 'string',
                example: 'REPLACE_WITH_CURRENT_UNIX_TIMESTAMP',
              },
            },
          );
        }
        if (
          policy.service === 'commerce' &&
          policy.method === 'GET' &&
          /^\/payments\/vnpay\/(return|ipn)$/.test(logicalPath)
        ) {
          params.push(
            {
              name: 'vnp_TxnRef',
              in: 'query',
              required: true,
              schema: { type: 'string', example: 'PASTE_VNPAY_TXN_REFERENCE' },
            },
            {
              name: 'vnp_Amount',
              in: 'query',
              required: true,
              schema: { type: 'string', example: '12500000' },
            },
            {
              name: 'vnp_ResponseCode',
              in: 'query',
              required: true,
              schema: { type: 'string', example: '00' },
            },
            {
              name: 'vnp_SecureHash',
              in: 'query',
              required: true,
              description:
                'Must be the genuine VNPay signature for the complete callback query; a placeholder cannot pass verification.',
              schema: {
                type: 'string',
                example: 'PASTE_VNPAY_SECURE_HASH_HERE',
              },
            },
          );
        }
        if (
          policy.service === 'catalog' &&
          policy.method === 'GET' &&
          logicalPath === '/products/mine'
        ) {
          params.push(
            {
              name: 'search',
              in: 'query',
              required: false,
              schema: { type: 'string', example: 'iphone' },
            },
            {
              name: 'categoryId',
              in: 'query',
              required: false,
              schema: { type: 'string', format: 'uuid' },
            },
            {
              name: 'brand',
              in: 'query',
              required: false,
              schema: { type: 'string', example: 'Apple' },
            },
            {
              name: 'status',
              in: 'query',
              required: false,
              schema: {
                type: 'string',
                enum: ['DRAFT', 'ACTIVE', 'INACTIVE', 'ARCHIVED'],
              },
            },
            {
              name: 'minPrice',
              in: 'query',
              required: false,
              schema: { type: 'number', minimum: 0 },
            },
            {
              name: 'maxPrice',
              in: 'query',
              required: false,
              schema: { type: 'number', minimum: 0 },
            },
            {
              name: 'page',
              in: 'query',
              required: false,
              schema: { type: 'integer', minimum: 1, example: 1 },
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              schema: { type: 'integer', minimum: 1, example: 20 },
            },
          );
        }
        if (
          policy.service === 'commerce' &&
          policy.method === 'GET' &&
          logicalPath === '/seller/orders'
        ) {
          params.push(
            {
              name: 'page',
              in: 'query',
              required: false,
              schema: { type: 'integer', minimum: 1, example: 1 },
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              schema: {
                type: 'integer',
                minimum: 1,
                maximum: 100,
                example: 20,
              },
            },
            {
              name: 'status',
              in: 'query',
              required: false,
              schema: {
                type: 'string',
                enum: [
                  'PENDING_PAYMENT',
                  'PAID',
                  'PROCESSING',
                  'SHIPPED',
                  'COMPLETED',
                  'CANCELLED',
                  'REFUNDED',
                ],
              },
            },
            {
              name: 'paymentStatus',
              in: 'query',
              required: false,
              schema: {
                type: 'string',
                enum: ['UNPAID', 'PENDING', 'PAID', 'FAILED', 'REFUNDED'],
              },
            },
            {
              name: 'orderNumber',
              in: 'query',
              required: false,
              schema: { type: 'string', example: 'ORD-DEMO-000006' },
            },
            {
              name: 'startDate',
              in: 'query',
              required: false,
              schema: { type: 'string', format: 'date', example: '2026-11-01' },
            },
            {
              name: 'endDate',
              in: 'query',
              required: false,
              schema: { type: 'string', format: 'date', example: '2026-11-12' },
            },
          );
        }
        if (
          policy.service === 'commerce' &&
          policy.method === 'GET' &&
          logicalPath === '/seller/inventory'
        ) {
          params.push(
            {
              name: 'search',
              in: 'query',
              required: false,
              schema: { type: 'string' },
            },
            {
              name: 'page',
              in: 'query',
              required: false,
              schema: { type: 'integer', minimum: 1, example: 1 },
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              schema: {
                type: 'integer',
                minimum: 1,
                maximum: 100,
                example: 20,
              },
            },
          );
        }
        if (
          policy.service === 'commerce' &&
          policy.method === 'GET' &&
          logicalPath === '/promotions'
        ) {
          params.push({
            name: 'status',
            in: 'query',
            required: false,
            schema: {
              type: 'string',
              enum: ['DRAFT', 'ACTIVE', 'PAUSED', 'EXPIRED'],
              example: 'ACTIVE',
            },
          });
        }
        if (
          policy.service === 'identity' &&
          policy.method === 'GET' &&
          logicalPath === '/admin/roles'
        ) {
          params.push(
            {
              name: 'search',
              in: 'query',
              required: false,
              schema: { type: 'string', example: 'moderator' },
            },
            {
              name: 'sortBy',
              in: 'query',
              required: false,
              schema: {
                type: 'string',
                enum: ['name', 'code', 'createdAt'],
                example: 'name',
              },
            },
            {
              name: 'sortOrder',
              in: 'query',
              required: false,
              schema: { type: 'string', enum: ['ASC', 'DESC'], example: 'ASC' },
            },
          );
        }
        if (
          policy.service === 'identity' &&
          policy.method === 'GET' &&
          logicalPath === '/admin/system/configs'
        ) {
          params.push({
            name: 'search',
            in: 'query',
            required: false,
            schema: { type: 'string', example: 'PASSWORD' },
          });
        }
        if (
          policy.service === 'identity' &&
          policy.method === 'GET' &&
          logicalPath === '/admin/audit-logs'
        ) {
          params.push(
            {
              name: 'action',
              in: 'query',
              required: false,
              schema: { type: 'string', example: 'UserUpdated' },
            },
            {
              name: 'entityType',
              in: 'query',
              required: false,
              schema: { type: 'string', example: 'USER' },
            },
            {
              name: 'page',
              in: 'query',
              required: false,
              schema: { type: 'integer', minimum: 1, example: 1 },
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              schema: {
                type: 'integer',
                minimum: 1,
                maximum: 100,
                example: 20,
              },
            },
          );
        }
        if (
          policy.service === 'identity' &&
          policy.method === 'GET' &&
          logicalPath === '/admin/seller-upgrade-requests'
        ) {
          params.push(
            {
              name: 'status',
              in: 'query',
              required: false,
              schema: {
                type: 'string',
                enum: ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'],
                example: 'PENDING',
              },
            },
            {
              name: 'page',
              in: 'query',
              required: false,
              schema: { type: 'string', example: '1' },
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              schema: { type: 'string', example: '20' },
            },
          );
        }
        if (
          policy.service === 'reporting' &&
          policy.method === 'GET' &&
          /^\/admin\/reports\/(overview|daily|events)$/.test(logicalPath)
        ) {
          params.push(
            {
              name: 'fromDate',
              in: 'query',
              required: false,
              schema: { type: 'string', format: 'date', example: '2026-11-01' },
            },
            {
              name: 'toDate',
              in: 'query',
              required: false,
              schema: { type: 'string', format: 'date', example: '2026-11-12' },
            },
            {
              name: 'dimensionType',
              in: 'query',
              required: false,
              schema: { type: 'string', example: 'OVERALL' },
            },
            {
              name: 'dimensionValue',
              in: 'query',
              required: false,
              schema: { type: 'string', example: 'ALL' },
            },
            {
              name: 'status',
              in: 'query',
              required: false,
              schema: { type: 'string', example: 'PAID' },
            },
            {
              name: 'currency',
              in: 'query',
              required: false,
              schema: { type: 'string', example: 'VND' },
            },
            {
              name: 'page',
              in: 'query',
              required: false,
              schema: { type: 'integer', minimum: 1, example: 1 },
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              schema: {
                type: 'integer',
                minimum: 1,
                maximum: 100,
                example: 20,
              },
            },
          );
        }
        if (
          policy.service === 'catalog' &&
          policy.method === 'GET' &&
          logicalPath === '/search/products'
        ) {
          params.push(
            {
              name: 'q',
              in: 'query',
              required: false,
              schema: { type: 'string', maxLength: 200, example: 'iphone' },
            },
            {
              name: 'category',
              in: 'query',
              required: false,
              schema: {
                type: 'string',
                format: 'uuid',
                example: '22222222-2222-4222-8222-222222222222',
              },
            },
            {
              name: 'minPrice',
              in: 'query',
              required: false,
              schema: { type: 'integer', minimum: 0, example: 1000000 },
            },
            {
              name: 'maxPrice',
              in: 'query',
              required: false,
              schema: { type: 'integer', minimum: 0, example: 30000000 },
            },
            {
              name: 'status',
              in: 'query',
              required: false,
              schema: {
                type: 'string',
                enum: ['ACTIVE', 'INACTIVE', 'ARCHIVED', 'DRAFT'],
                example: 'ACTIVE',
              },
            },
            {
              name: 'sellerId',
              in: 'query',
              required: false,
              schema: { type: 'string', format: 'uuid' },
            },
            {
              name: 'brand',
              in: 'query',
              required: false,
              schema: { type: 'string', maxLength: 200, example: 'Apple' },
            },
            {
              name: 'sortBy',
              in: 'query',
              required: false,
              schema: {
                type: 'string',
                enum: ['relevance', 'popularity', 'price', 'name', 'createdAt'],
                example: 'relevance',
              },
            },
            {
              name: 'sortOrder',
              in: 'query',
              required: false,
              schema: {
                type: 'string',
                enum: ['ASC', 'DESC'],
                example: 'DESC',
              },
            },
            {
              name: 'page',
              in: 'query',
              required: false,
              schema: { type: 'integer', minimum: 1, example: 1 },
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              schema: {
                type: 'integer',
                minimum: 1,
                maximum: 100,
                example: 20,
              },
            },
          );
        }
        if (
          policy.service === 'catalog' &&
          policy.method === 'GET' &&
          logicalPath === '/discovery/products'
        ) {
          params.push(
            {
              name: 'mode',
              in: 'query',
              required: false,
              schema: {
                type: 'string',
                enum: ['POPULAR', 'TRENDING', 'AUCTION_ENDING_SOON'],
                example: 'POPULAR',
              },
            },
            {
              name: 'category',
              in: 'query',
              required: false,
              schema: {
                type: 'string',
                format: 'uuid',
                example: '22222222-2222-4222-8222-222222222222',
              },
            },
            {
              name: 'page',
              in: 'query',
              required: false,
              schema: { type: 'integer', minimum: 1, example: 1 },
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              schema: {
                type: 'integer',
                minimum: 1,
                maximum: 100,
                example: 20,
              },
            },
          );
        }
        if (
          policy.service === 'notification' &&
          policy.method === 'GET' &&
          logicalPath === '/notifications'
        ) {
          params.push(
            {
              name: 'type',
              in: 'query',
              required: false,
              schema: {
                type: 'string',
                enum: [
                  'ORDER',
                  'PAYMENT',
                  'AUCTION_WON',
                  'AUCTION_PAYMENT_TIMEOUT',
                  'AUCTION_ACTIVITY',
                  'SHIPPING',
                  'ACCOUNT',
                ],
                example: 'AUCTION_WON',
              },
            },
            {
              name: 'channel',
              in: 'query',
              required: false,
              schema: {
                type: 'string',
                enum: ['EMAIL', 'PUSH'],
                example: 'PUSH',
              },
            },
            {
              name: 'status',
              in: 'query',
              required: false,
              schema: {
                type: 'string',
                enum: ['PENDING', 'SENT', 'DELIVERED', 'FAILED', 'BOUNCED'],
                example: 'SENT',
              },
            },
            {
              name: 'unreadOnly',
              in: 'query',
              required: false,
              schema: {
                type: 'string',
                enum: ['true', 'false'],
                example: 'true',
              },
            },
            {
              name: 'from',
              in: 'query',
              required: false,
              schema: {
                type: 'string',
                format: 'date-time',
                example: '2026-11-01T00:00:00.000Z',
              },
            },
            {
              name: 'to',
              in: 'query',
              required: false,
              schema: {
                type: 'string',
                format: 'date-time',
                example: '2026-11-12T23:59:59.999Z',
              },
            },
            {
              name: 'page',
              in: 'query',
              required: false,
              schema: { type: 'integer', minimum: 1, example: 1 },
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              schema: {
                type: 'integer',
                minimum: 1,
                maximum: 100,
                example: 10,
              },
            },
          );
        }
        if (
          policy.service === 'notification' &&
          policy.method === 'GET' &&
          logicalPath === '/event-logs'
        ) {
          params.push(
            {
              name: 'search',
              in: 'query',
              required: false,
              schema: { type: 'string', maxLength: 200, example: 'OrderPaid' },
            },
            {
              name: 'eventType',
              in: 'query',
              required: false,
              schema: { type: 'string', maxLength: 100, example: 'OrderPaid' },
            },
            {
              name: 'action',
              in: 'query',
              required: false,
              schema: {
                type: 'string',
                enum: ['PUBLISH', 'RECEIVE'],
                example: 'RECEIVE',
              },
            },
            {
              name: 'traceId',
              in: 'query',
              required: false,
              schema: {
                type: 'string',
                maxLength: 200,
                example: 'trace-demo-001',
              },
            },
            {
              name: 'from',
              in: 'query',
              required: false,
              schema: {
                type: 'string',
                format: 'date-time',
                example: '2026-11-01T00:00:00.000Z',
              },
            },
            {
              name: 'to',
              in: 'query',
              required: false,
              schema: {
                type: 'string',
                format: 'date-time',
                example: '2026-11-12T23:59:59.999Z',
              },
            },
            {
              name: 'sortBy',
              in: 'query',
              required: false,
              schema: {
                type: 'string',
                enum: [
                  'createdAt',
                  'eventType',
                  'action',
                  'operator',
                  'eventId',
                ],
                example: 'createdAt',
              },
            },
            {
              name: 'sortOrder',
              in: 'query',
              required: false,
              schema: {
                type: 'string',
                enum: ['ASC', 'DESC'],
                example: 'DESC',
              },
            },
            {
              name: 'page',
              in: 'query',
              required: false,
              schema: { type: 'integer', minimum: 1, example: 1 },
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              schema: {
                type: 'integer',
                minimum: 1,
                maximum: 100,
                example: 10,
              },
            },
          );
        }
        if (
          policy.service === 'fulfillment' &&
          policy.method === 'GET' &&
          logicalPath === '/inventory/balances'
        ) {
          params.push(
            {
              name: 'skuId',
              in: 'query',
              required: false,
              schema: {
                type: 'string',
                format: 'uuid',
                example: '33333333-3333-4333-8333-333333333331',
              },
            },
            {
              name: 'warehouseId',
              in: 'query',
              required: false,
              schema: {
                type: 'string',
                format: 'uuid',
                example: '00000000-0000-4000-8000-000000000001',
              },
            },
            {
              name: 'search',
              in: 'query',
              required: false,
              schema: { type: 'string', maxLength: 120, example: '33333333' },
            },
            {
              name: 'hasReserved',
              in: 'query',
              required: false,
              schema: {
                type: 'string',
                enum: ['true', 'false'],
                example: 'true',
              },
            },
            {
              name: 'page',
              in: 'query',
              required: false,
              schema: { type: 'integer', minimum: 1, example: 1 },
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              schema: {
                type: 'integer',
                minimum: 1,
                maximum: 100,
                example: 20,
              },
            },
          );
        }
        if (
          policy.service === 'fulfillment' &&
          policy.method === 'GET' &&
          /^\/inventory\/skus\/[^/]+$/.test(logicalPath)
        ) {
          params.push({
            name: 'warehouseId',
            in: 'query',
            required: true,
            schema: {
              type: 'string',
              format: 'uuid',
              example: '00000000-0000-4000-8000-000000000001',
            },
          });
        }
        if (
          policy.service === 'fulfillment' &&
          policy.method === 'GET' &&
          logicalPath === '/inventory/movements'
        ) {
          params.push(
            {
              name: 'skuId',
              in: 'query',
              required: false,
              schema: { type: 'string', format: 'uuid' },
            },
            {
              name: 'warehouseId',
              in: 'query',
              required: false,
              schema: { type: 'string', format: 'uuid' },
            },
            {
              name: 'movementType',
              in: 'query',
              required: false,
              schema: {
                type: 'string',
                enum: [
                  'INTAKE',
                  'RESERVE',
                  'RELEASE',
                  'COMMIT',
                  'PICK',
                  'SHIP',
                  'ADJUSTMENT',
                  'RETURN',
                ],
                example: 'INTAKE',
              },
            },
            {
              name: 'page',
              in: 'query',
              required: false,
              schema: { type: 'integer', minimum: 1, example: 1 },
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              schema: {
                type: 'integer',
                minimum: 1,
                maximum: 100,
                example: 20,
              },
            },
          );
        }
        if (
          policy.service === 'reporting' &&
          policy.method === 'GET' &&
          logicalPath === '/reports/kpis'
        ) {
          params.push(
            {
              name: 'date',
              in: 'query',
              required: false,
              schema: { type: 'string', format: 'date', example: '2026-11-12' },
            },
            {
              name: 'window',
              in: 'query',
              required: false,
              schema: {
                type: 'string',
                enum: ['DAILY', 'ALL_TIME'],
                example: 'ALL_TIME',
              },
            },
            {
              name: 'timezone',
              in: 'query',
              required: false,
              schema: { type: 'string', example: 'Asia/Ho_Chi_Minh' },
            },
            {
              name: 'currency',
              in: 'query',
              required: false,
              schema: { type: 'string', example: 'VND' },
            },
            {
              name: 'dimensionType',
              in: 'query',
              required: false,
              schema: { type: 'string', example: 'OVERALL' },
            },
            {
              name: 'dimensionValue',
              in: 'query',
              required: false,
              schema: { type: 'string', example: 'ALL' },
            },
          );
        }
        if (
          policy.service === 'reporting' &&
          policy.method === 'GET' &&
          logicalPath === '/seller/reports/sales'
        ) {
          params.push(
            {
              name: 'fromDate',
              in: 'query',
              required: false,
              schema: { type: 'string', format: 'date', example: '2026-11-01' },
            },
            {
              name: 'toDate',
              in: 'query',
              required: false,
              schema: { type: 'string', format: 'date', example: '2026-11-12' },
            },
          );
        }
        if (
          policy.service === 'reporting' &&
          policy.method === 'GET' &&
          logicalPath === '/reports/exports'
        ) {
          params.push(
            {
              name: 'status',
              in: 'query',
              required: false,
              schema: {
                type: 'string',
                enum: ['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'],
              },
            },
            {
              name: 'jobType',
              in: 'query',
              required: false,
              schema: {
                type: 'string',
                enum: ['DAILY_KPI', 'ORDERS_SUMMARY', 'REVENUE_AUDIT'],
              },
            },
          );
        }
        if (
          policy.service === 'identity' &&
          policy.method === 'GET' &&
          logicalPath === '/admin/users'
        ) {
          params.push(
            {
              name: 'search',
              in: 'query',
              required: false,
              description:
                'Case-insensitive match against full name, email or phone.',
              schema: { type: 'string', maxLength: 200, example: 'Nguyen' },
            },
            {
              name: 'query',
              in: 'query',
              required: false,
              description:
                'Alias of search; case-insensitive match against full name, email or phone.',
              schema: {
                type: 'string',
                maxLength: 200,
                example: 'buyer@nexus.local',
              },
            },
            {
              name: 'status',
              in: 'query',
              required: false,
              schema: {
                type: 'string',
                enum: ['ACTIVE', 'INACTIVE', 'SUSPENDED', 'DELETED'],
                example: 'ACTIVE',
              },
            },
            {
              name: 'gender',
              in: 'query',
              required: false,
              schema: {
                type: 'string',
                enum: ['MALE', 'FEMALE', 'OTHER', 'UNSPECIFIED'],
                example: 'UNSPECIFIED',
              },
            },
            {
              name: 'page',
              in: 'query',
              required: false,
              description: '1-based page index. Defaults to 1.',
              schema: { type: 'integer', minimum: 1, default: 1, example: 1 },
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              description:
                'Number of users per page requested by the client (1–100); defaults to 10.',
              schema: {
                type: 'integer',
                minimum: 1,
                maximum: 100,
                default: 10,
                example: 20,
              },
            },
            {
              name: 'sortBy',
              in: 'query',
              required: false,
              schema: {
                type: 'string',
                enum: ['fullName', 'email', 'phone', 'createdAt', 'status'],
                example: 'fullName',
              },
            },
            {
              name: 'sortOrder',
              in: 'query',
              required: false,
              schema: { type: 'string', enum: ['ASC', 'DESC'], example: 'ASC' },
            },
          );
        }
        if (
          policy.service === 'identity' &&
          policy.method === 'GET' &&
          /\/reputation\/eligibility$/.test(logicalPath)
        ) {
          params.push({
            name: 'action',
            in: 'query',
            required: true,
            schema: { type: 'string', example: 'BID' },
          });
        }
        if (
          policy.service === 'identity' &&
          policy.method === 'GET' &&
          /\/(history|ratings)$/.test(logicalPath)
        ) {
          params.push(
            {
              name: 'page',
              in: 'query',
              required: false,
              schema: { type: 'integer', example: 1 },
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              schema: { type: 'integer', example: 20 },
            },
          );
        }
        const operation: Record<string, unknown> = {
          tags: [`Gateway → ${policy.service}`],
          summary: `${policy.method} ${openApiPath.replace('/api/v1', '') || '/'}`,
          description: operationDescription(policy, logicalPath, openApiPath),
          operationId: `gateway_${policy.service}_${policy.method.toLowerCase()}_${openApiPath.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '')}`,
          parameters: params,
          responses: {
            '200': {
              description: 'Upstream response was forwarded by the Gateway.',
            },
            '400': { description: 'Request validation failed.' },
            '401': {
              description: 'Missing, invalid, expired or revoked access token.',
            },
            '403': {
              description:
                'Missing Gateway policy or insufficient SRS privilege.',
            },
            '404': {
              description: 'Gateway route or upstream endpoint not found.',
            },
            '502': {
              description: 'Upstream service failed or was unavailable.',
            },
            '504': { description: 'Upstream response timed out.' },
          },
          'x-nexus-integration': {
            service: policy.service,
            gatewayPolicyConfigured: true,
            sourceStatus: currentSourceStatus(
              policy.service,
              policy.method,
              logicalPath,
            ).code,
            requiredPrivileges: policy.permissions || [],
            requiredRoles: policy.roles || [],
          },
        };
        if (
          policy.service === 'commerce' &&
          policy.method === 'POST' &&
          /^\/payments\/webhooks\/[^/]+$/.test(logicalPath)
        ) {
          operation.description = `${String(operation.description)}\n\nIntegration warning: the current Commerce module binds VnpayPaymentProvider. Its parser expects raw vnp_* fields and reads vnp_SecureHash from the JSON body. The controller describes X-Payment-Signature/X-Payment-Timestamp HMAC verification, but the current VNPay provider implementation does not enforce that timestamped HMAC contract. Replace the body hash with a genuine provider signature and confirm the Commerce-side contract with its owner before treating this Try it out sample as executable.`;
        }
        if (
          policy.service === 'commerce' &&
          policy.method === 'GET' &&
          /^\/payments\/vnpay\/(return|ipn)$/.test(logicalPath)
        ) {
          operation.description = `${String(operation.description)}\n\nThe vnp_SecureHash query value must be the genuine signature generated by VNPay for the complete callback query. The placeholder in Swagger is not executable.`;
        }
        if (policy.anonymous) operation.security = [];
        else if (policy.optionalAuth) operation.security = [{ bearer: [] }, {}];
        else operation.security = [{ bearer: [] }];
        const matchablePath = logicalPath.replace(/\{[^}]+\}/g, 'route-id');
        const hasRequestBody =
          ['post', 'put', 'patch'].includes(method) &&
          !(
            policy.service === 'auction' &&
            policy.method === 'POST' &&
            /^\/auctions\/[^/]+\/deposit$/.test(logicalPath)
          ) &&
          !/\/notifications(?:\/[^/]+\/read|\/read-all)$/.test(logicalPath) &&
          !/\/checkout\/[^/]+\/cancel$/.test(logicalPath) &&
          !/\/orders\/[^/]+\/cancel$/.test(logicalPath) &&
          !/\/admin\/seller-upgrade-requests\/[^/]+\/approve$/.test(
            logicalPath,
          ) &&
          !/\/me\/seller-upgrade-requests\/[^/]+\/cancel$/.test(logicalPath) &&
          !(
            policy.service === 'reporting' &&
            logicalPath === '/seller/reports/exports'
          ) &&
          !(policy.service === 'commerce' && logicalPath === '/cart/merge') &&
          !/\/orders\/[^/]+\/invoices$/.test(logicalPath) &&
          !/\/invoices\/[^/]+\/retry$/.test(logicalPath) &&
          !(
            policy.service === 'chat' &&
            (/^\/conversations\/[^/]+\/(read|archive|close|reopen|block)$/.test(
              matchablePath,
            ) ||
              /^\/conversations\/[^/]+\/calls$/.test(matchablePath) ||
              /^\/conversations\/[^/]+\/calls\/[^/]+\/(accept|decline|cancel|end)$/.test(
                matchablePath,
              ))
          );
        if (hasRequestBody) {
          const isProductImageUpload =
            policy.service === 'catalog' &&
            policy.method === 'POST' &&
            /\/products\/[^/]+\/images\/upload$/.test(matchablePath);
          const isChatAttachmentUpload =
            policy.service === 'chat' &&
            policy.method === 'POST' &&
            /^\/conversations\/[^/]+\/messages\/attachments$/.test(
              matchablePath,
            );
          const sampleBody = requestBodyExample(openApiPath, method);
          operation.requestBody = {
            required:
              !(policy.method === 'POST' && logicalPath === '/auth/logout') &&
              !(
                policy.method === 'POST' && logicalPath === '/checkout/quote'
              ) &&
              !(
                policy.service === 'commerce' &&
                policy.method === 'POST' &&
                /^\/payments\/[^/]+\/cancel$/.test(logicalPath)
              ) &&
              !(
                policy.method === 'PATCH' &&
                (/^\/products\/[^/]+$/.test(logicalPath) ||
                  /^\/products\/[^/]+\/(images|skus)\/[^/]+$/.test(
                    logicalPath,
                  ) ||
                  /^\/categories\/[^/]+$/.test(logicalPath) ||
                  /^\/promotions\/[^/]+$/.test(logicalPath) ||
                  /^\/me\/addresses\/[^/]+$/.test(logicalPath))
              ),
            content: isChatAttachmentUpload
              ? {
                  'multipart/form-data': {
                    schema: {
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
                        clientMessageId: { type: 'string', maxLength: 100 },
                      },
                    },
                  },
                }
              : isProductImageUpload
                ? {
                    'multipart/form-data': {
                      schema: {
                        type: 'object',
                        properties: {
                          file: { type: 'string', format: 'binary' },
                        },
                        required: ['file'],
                      },
                      encoding: { file: { contentType: 'image/*' } },
                    },
                  }
                : {
                    'application/json': {
                      schema: schemaFromExample(sampleBody),
                      ...(sampleBody !== undefined &&
                      sampleBody !== null &&
                      (Array.isArray(sampleBody)
                        ? sampleBody.length > 0
                        : typeof sampleBody === 'object' &&
                          (Object.keys(sampleBody as Record<string, unknown>)
                            .length > 0 ||
                            (policy.service === 'commerce' &&
                              logicalPath === '/checkout/quote')))
                        ? {
                            examples: {
                              sample: {
                                summary:
                                  'DTO-shaped sample request; replace IDs/tokens with values from your environment.',
                                value: sampleBody,
                              },
                            },
                          }
                        : {}),
                    },
                  },
          };
        }
        pathItem[method] = operation;
      }
    }
  }
  document.tags = [
    ...(Array.isArray(document.tags) ? document.tags : []),
    ...Object.keys(SERVICE_ALIASES).map((service) => ({
      name: `Gateway → ${service}`,
      description: `Routes proxied by the Gateway to ${service}. Check Current upstream status in each operation before treating a business endpoint as implemented.`,
    })),
  ];
}

export function getGatewayRouteCatalog() {
  const unique = new Map<string, Record<string, unknown>>();
  for (const policy of GATEWAY_ROUTE_POLICIES) {
    for (const logicalPath of regexToOpenApiPaths(policy.path)) {
      const paths = openApiPathsForPolicy(policy, logicalPath);
      for (const path of paths) {
        const key = `${policy.method}:${path}`;
        // The policy table is ordered from specific to generic. Preserve the first match,
        // exactly as resolveExternalRoute() does, so diagnostics never report conflicting policies.
        if (unique.has(key)) continue;
        const status = currentSourceStatus(
          policy.service,
          policy.method,
          logicalPath,
        );
        unique.set(key, {
          method: policy.method,
          path,
          upstreamService: policy.service,
          requiredPrivileges: policy.permissions || [],
          requiredRoles: policy.roles || [],
          anonymous: Boolean(policy.anonymous),
          optionalAuth: Boolean(policy.optionalAuth),
          gatewayPolicy: 'configured',
          upstreamSourceStatus: status.code,
          note: status.label,
        });
      }
    }
  }
  return [...unique.values()].sort(
    (a, b) =>
      String(a.path).localeCompare(String(b.path)) ||
      String(a.method).localeCompare(String(b.method)),
  );
}
