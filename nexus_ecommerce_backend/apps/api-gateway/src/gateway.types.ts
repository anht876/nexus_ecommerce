export type GatewayServiceName =
  | 'identity'
  | 'catalog'
  | 'commerce'
  | 'auction'
  | 'fulfillment'
  | 'notification'
  | 'reporting'
  | 'chat';

export interface GatewayAuthContext {
  id: string;
  email: string;
  fullName?: string;
  roles: string[];
  permissions: string[];
  sessionId?: string;
  activeMode?: 'BUYER' | 'SELLER' | null;
}

export interface GatewayRoutePolicy {
  service: GatewayServiceName;
  method: string;
  path: RegExp;
  permissions?: string[];
  roles?: string[];
  anonymous?: boolean;
  /** Allows guest access when there is no Authorization header; supplied tokens are still verified. */
  optionalAuth?: boolean;
}

export interface GatewayResolvedRoute {
  service: GatewayServiceName;
  logicalPath: string;
  policy: GatewayRoutePolicy;
}

export const GATEWAY_SERVICES: GatewayServiceName[] = [
  'identity',
  'catalog',
  'commerce',
  'auction',
  'fulfillment',
  'notification',
  'reporting',
  'chat',
];
