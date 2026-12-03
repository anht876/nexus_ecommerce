import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import type { IncomingMessage, Server as HttpServer } from 'node:http';
import type { Duplex } from 'node:stream';
import { IdentityAuthorizerService } from './identity-authorizer.service.js';
import type {
  GatewayAuthContext,
  GatewayServiceName,
} from './gateway.types.js';

const WEBSOCKET_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_FRAME_BYTES = 64 * 1024;
const MAX_FRAGMENTS = 128;
const AUTH_TIMEOUT_MS = 5_000;
const MAX_CONNECTIONS = 1_000;
const MAX_BUFFER_BYTES = 1024 * 1024;
const MAX_PENDING_WRITE_BYTES = 1024 * 1024;
const AUTH_REVALIDATION_INTERVAL_MS = 60_000;

type JsonRecord = Record<string, unknown>;
type TextMessageHandler = (message: string) => void;
type CloseHandler = () => void;

/** Minimal RFC 6455 server-side peer. Only text messages and control frames are supported. */
class WebSocketPeer {
  private buffer = Buffer.alloc(0);
  private fragmentedOpcode: number | undefined;
  private fragments: Buffer[] = [];
  private closed = false;
  private closeNotified = false;

  constructor(
    private readonly socket: Duplex,
    private readonly onText: TextMessageHandler,
    private readonly onClosed: CloseHandler,
  ) {
    socket.on('data', (chunk: Buffer) => this.consume(chunk));
    socket.on('close', () => this.finish());
    socket.on('end', () => this.finish());
    socket.on('error', () => this.finish());
  }

  feed(chunk: Buffer): void {
    if (chunk.length) this.consume(chunk);
  }

  isClosed(): boolean {
    return this.closed || this.socket.destroyed;
  }

  sendJson(value: unknown): void {
    if (this.closed || this.socket.destroyed) return;
    if (this.socket.writableLength > MAX_PENDING_WRITE_BYTES) {
      this.close(1013, 'Client is too slow');
      return;
    }
    const payload = Buffer.from(JSON.stringify(value), 'utf8');
    if (payload.length > MAX_FRAME_BYTES) return;
    this.socket.write(this.encodeFrame(0x1, payload));
  }

  close(code = 1000, reason = ''): void {
    if (this.closed) return;
    this.closed = true;
    const reasonBytes = Buffer.from(reason, 'utf8').subarray(0, 123);
    const payload = Buffer.alloc(2 + reasonBytes.length);
    payload.writeUInt16BE(code, 0);
    reasonBytes.copy(payload, 2);
    if (!this.socket.destroyed) this.socket.end(this.encodeFrame(0x8, payload));
    this.finish();
  }

  private consume(chunk: Buffer): void {
    if (this.closed) return;
    if (this.buffer.length + chunk.length > MAX_BUFFER_BYTES) {
      this.close(1009, 'Receive buffer exceeded');
      return;
    }
    this.buffer = this.buffer.length
      ? Buffer.concat([this.buffer, chunk])
      : chunk;
    while (this.buffer.length >= 2 && !this.closed) {
      const first = this.buffer[0];
      const second = this.buffer[1];
      const fin = (first & 0x80) !== 0;
      const rsv = first & 0x70;
      const opcode = first & 0x0f;
      const masked = (second & 0x80) !== 0;
      let payloadLength = second & 0x7f;
      let offset = 2;

      if (rsv !== 0 || !masked) {
        this.close(1002, 'Invalid WebSocket frame');
        return;
      }
      if (payloadLength === 126) {
        if (this.buffer.length < 4) return;
        payloadLength = this.buffer.readUInt16BE(2);
        if (payloadLength < 126) {
          this.close(1002, 'Non-canonical frame length');
          return;
        }
        offset = 4;
      } else if (payloadLength === 127) {
        if (this.buffer.length < 10) return;
        const extendedLength = this.buffer.readBigUInt64BE(2);
        if (extendedLength < 65_536n) {
          this.close(1002, 'Non-canonical frame length');
          return;
        }
        if (extendedLength > BigInt(MAX_FRAME_BYTES)) {
          this.close(1009, 'Message too large');
          return;
        }
        payloadLength = Number(extendedLength);
        offset = 10;
      }
      const isControlFrame = opcode >= 0x8;
      if (
        payloadLength > MAX_FRAME_BYTES ||
        (isControlFrame && (!fin || payloadLength > 125))
      ) {
        this.close(
          payloadLength > MAX_FRAME_BYTES ? 1009 : 1002,
          'Invalid WebSocket frame size',
        );
        return;
      }
      if (this.buffer.length < offset + 4 + payloadLength) return;

      const mask = this.buffer.subarray(offset, offset + 4);
      offset += 4;
      const payload = Buffer.allocUnsafe(payloadLength);
      for (let index = 0; index < payloadLength; index += 1) {
        payload[index] = this.buffer[offset + index] ^ mask[index % 4];
      }
      this.buffer = this.buffer.subarray(offset + payloadLength);
      this.handleFrame(opcode, fin, payload);
    }
  }

  private handleFrame(opcode: number, fin: boolean, payload: Buffer): void {
    if (opcode === 0x8) {
      if (payload.length === 1) {
        this.close(1002, 'Invalid close payload');
        return;
      }
      if (payload.length >= 2) {
        const code = payload.readUInt16BE(0);
        const validCode =
          (code >= 1000 &&
            code <= 1014 &&
            ![1004, 1005, 1006].includes(code)) ||
          (code >= 3000 && code <= 4999);
        if (!validCode) {
          this.close(1002, 'Invalid close status code');
          return;
        }
        try {
          new TextDecoder('utf-8', { fatal: true }).decode(payload.subarray(2));
        } catch {
          this.close(1007, 'Invalid close reason');
          return;
        }
      }
      if (!this.closed) {
        this.closed = true;
        if (!this.socket.destroyed)
          this.socket.end(this.encodeFrame(0x8, payload.subarray(0, 125)));
      }
      this.finish();
      return;
    }
    if (opcode === 0x9) {
      if (!this.closed && !this.socket.destroyed)
        this.socket.write(this.encodeFrame(0xa, payload));
      return;
    }
    if (opcode === 0xa) return;
    if (opcode === 0x2) {
      this.close(1003, 'Binary messages are not supported');
      return;
    }
    if (opcode === 0x1) {
      if (this.fragmentedOpcode !== undefined) {
        this.close(1002, 'Unexpected data frame');
        return;
      }
      if (fin) this.deliverText(payload);
      else {
        this.fragmentedOpcode = opcode;
        this.fragments = [payload];
      }
      return;
    }
    if (opcode === 0x0) {
      if (this.fragmentedOpcode === undefined) {
        this.close(1002, 'Unexpected continuation frame');
        return;
      }
      if (this.fragments.length >= MAX_FRAGMENTS) {
        this.close(1009, 'Too many fragments');
        return;
      }
      const fragmentedBytes =
        this.fragments.reduce((total, fragment) => total + fragment.length, 0) +
        payload.length;
      if (fragmentedBytes > MAX_FRAME_BYTES) {
        this.close(1009, 'Message too large');
        return;
      }
      this.fragments.push(payload);
      if (fin) {
        const complete = Buffer.concat(this.fragments);
        this.fragments = [];
        this.fragmentedOpcode = undefined;
        if (complete.length > MAX_FRAME_BYTES)
          this.close(1009, 'Message too large');
        else this.deliverText(complete);
      }
      return;
    }
    this.close(1002, 'Unsupported WebSocket opcode');
  }

  private deliverText(payload: Buffer): void {
    try {
      this.onText(new TextDecoder('utf-8', { fatal: true }).decode(payload));
    } catch {
      this.close(1007, 'Invalid UTF-8 payload');
    }
  }

  private encodeFrame(opcode: number, payload: Buffer): Buffer {
    let header: Buffer;
    if (payload.length < 126) {
      header = Buffer.allocUnsafe(2);
      header[1] = payload.length;
    } else if (payload.length <= 0xffff) {
      header = Buffer.allocUnsafe(4);
      header[1] = 126;
      header.writeUInt16BE(payload.length, 2);
    } else {
      header = Buffer.allocUnsafe(10);
      header[1] = 127;
      header.writeBigUInt64BE(BigInt(payload.length), 2);
    }
    header[0] = 0x80 | opcode;
    return Buffer.concat([header, payload]);
  }

  private finish(): void {
    if (this.closeNotified) return;
    this.closeNotified = true;
    this.onClosed();
  }
}

interface RealtimeClient {
  peer: WebSocketPeer;
  context?: GatewayAuthContext;
  authenticating: boolean;
  authTimeout?: NodeJS.Timeout;
  expiryTimeout?: NodeJS.Timeout;
  validationInterval?: NodeJS.Timeout;
  authorization?: string;
}

interface RealtimeAudience {
  userIds?: string[];
  roles?: string[];
  broadcast?: boolean;
}

interface RealtimeEventPayload {
  eventId: string;
  type: string;
  source: GatewayServiceName;
  occurredAt: string;
  data: JsonRecord;
}

@Injectable()
export class GatewayRealtimeService {
  private readonly logger = new Logger(GatewayRealtimeService.name);
  private readonly connections = new Set<RealtimeClient>();
  private readonly clients = new Set<RealtimeClient>();
  private readonly clientsByUser = new Map<string, Set<RealtimeClient>>();
  private readonly clientsByRole = new Map<string, Set<RealtimeClient>>();
  private readonly lastSeenByUserId = new Map<string, string>();
  private allowedOrigins: Set<string> = new Set();
  private attached = false;

  constructor(private readonly identityAuthorizer: IdentityAuthorizerService) {}

  attach(httpServer: HttpServer, allowedOrigins: string[]): void {
    if (this.attached) return;
    this.attached = true;
    this.allowedOrigins = new Set(allowedOrigins);
    httpServer.on('upgrade', (request, socket, head) =>
      this.handleUpgrade(request, socket, head),
    );
    this.logger.log('Native WebSocket endpoint attached at /realtime.');
  }

  getPresence(userId: string): {
    userId: string;
    online: boolean;
    lastActiveAt: string | null;
  } {
    const online = (this.clientsByUser.get(userId)?.size ?? 0) > 0;
    return {
      userId,
      online,
      lastActiveAt: online ? null : (this.lastSeenByUserId.get(userId) ?? null),
    };
  }

  publishFromService(
    caller: GatewayServiceName,
    input: unknown,
  ): { accepted: true; eventId: string; matchedConnections: number } {
    if (!this.isRecord(input)) this.invalidEvent();
    const type = input.type;
    const data = input.data;
    const audienceInput = input.audience;
    if (
      typeof type !== 'string' ||
      !/^[a-z][a-z0-9]*(?:[._-][a-z0-9]+){1,7}$/.test(type) ||
      type.length > 100
    )
      this.invalidEvent();
    if (!type.startsWith(`${caller}.`)) {
      throw new ForbiddenException({
        code: 'REALTIME_EVENT_NAMESPACE_FORBIDDEN',
        message: `Service "${caller}" may only publish events in its own namespace.`,
      });
    }
    if (
      !this.isRecord(data) ||
      Buffer.byteLength(JSON.stringify(data), 'utf8') > 48 * 1024
    )
      this.invalidEvent();
    if (!this.isRecord(audienceInput)) this.invalidEvent();

    const userIds = this.readAudienceStrings(audienceInput.userIds, 500, 128);
    const roles = this.readAudienceStrings(audienceInput.roles, 50, 64);
    if (roles.some((role) => !/^[A-Z][A-Z0-9_]{0,63}$/.test(role)))
      this.invalidEvent();
    const broadcast = audienceInput.broadcast === true;
    if (!broadcast && userIds.length === 0 && roles.length === 0)
      this.invalidEvent();
    if (
      audienceInput.broadcast !== undefined &&
      typeof audienceInput.broadcast !== 'boolean'
    )
      this.invalidEvent();

    const eventId =
      typeof input.eventId === 'string' &&
      /^[A-Za-z0-9._:-]{1,128}$/.test(input.eventId)
        ? input.eventId
        : randomUUID();
    const occurredAt =
      typeof input.occurredAt === 'string' &&
      !Number.isNaN(Date.parse(input.occurredAt))
        ? new Date(input.occurredAt).toISOString()
        : new Date().toISOString();
    const event: RealtimeEventPayload = {
      eventId,
      type,
      source: caller,
      occurredAt,
      data,
    };
    const targets = new Set<RealtimeClient>();

    if (broadcast) {
      for (const client of this.clients) targets.add(client);
    }
    for (const userId of userIds) {
      for (const client of this.clientsByUser.get(userId) ?? [])
        targets.add(client);
    }
    for (const role of roles) {
      for (const client of this.clientsByRole.get(role) ?? [])
        targets.add(client);
    }

    let matchedConnections = 0;
    for (const client of targets) {
      if (!client.context) continue;
      const sessionId =
        typeof data.sessionId === 'string' ? data.sessionId : undefined;
      const exceptSessionId =
        typeof data.exceptSessionId === 'string'
          ? data.exceptSessionId
          : undefined;
      if (
        (type === 'identity.session.revoked' ||
          type === 'identity.account-mode.changed') &&
        sessionId &&
        client.context.sessionId !== sessionId
      )
        continue;
      if (
        type === 'identity.sessions.revoked' &&
        exceptSessionId &&
        client.context.sessionId === exceptSessionId
      )
        continue;

      client.peer.sendJson({ type: 'event', event });
      matchedConnections += 1;
      if (type === 'identity.session.revoked')
        client.peer.close(4001, 'SESSION_REVOKED');
      if (
        type === 'identity.sessions.revoked' &&
        (!exceptSessionId || client.context.sessionId !== exceptSessionId)
      ) {
        client.peer.close(4001, 'SESSION_REVOKED');
      }
      if (type === 'identity.authorization.changed')
        client.peer.close(4002, 'AUTHORIZATION_CHANGED');
    }

    return { accepted: true, eventId, matchedConnections };
  }

  private handleUpgrade(
    request: IncomingMessage,
    socket: Duplex,
    head: Buffer,
  ): void {
    let pathname: string;
    try {
      pathname = new URL(request.url || '/', 'http://gateway.local').pathname;
    } catch {
      socket.end(
        'HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n',
      );
      return;
    }
    if (pathname !== '/realtime') {
      socket.end(
        'HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n',
      );
      return;
    }
    if (this.connections.size >= MAX_CONNECTIONS) {
      socket.end(
        'HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\nRetry-After: 5\r\nContent-Length: 0\r\n\r\n',
      );
      return;
    }

    const origin = request.headers.origin;
    const key = request.headers['sec-websocket-key'];
    const connectionHeader = String(request.headers.connection || '')
      .toLowerCase()
      .split(',')
      .map((part) => part.trim());
    const decodedKey =
      typeof key === 'string' ? Buffer.from(key, 'base64') : Buffer.alloc(0);
    const validKey =
      typeof key === 'string' &&
      decodedKey.length === 16 &&
      decodedKey.toString('base64') === key;
    const validHandshake =
      request.method === 'GET' &&
      String(request.headers.upgrade || '').toLowerCase() === 'websocket' &&
      connectionHeader.includes('upgrade') &&
      request.headers['sec-websocket-version'] === '13' &&
      validKey;
    if (!validHandshake || (origin && !this.allowedOrigins.has(origin))) {
      socket.end(
        'HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n',
      );
      return;
    }

    const accept = createHash('sha1')
      .update(`${key}${WEBSOCKET_GUID}`)
      .digest('base64');
    socket.write(
      [
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${accept}`,
        '\r\n',
      ].join('\r\n'),
    );

    const client: RealtimeClient = {
      peer: undefined as unknown as WebSocketPeer,
      authenticating: false,
    };
    client.peer = new WebSocketPeer(
      socket,
      (message) => void this.handleClientMessage(client, message),
      () => this.removeClient(client),
    );
    this.connections.add(client);
    client.authTimeout = setTimeout(() => {
      if (!client.context) client.peer.close(1008, 'Authentication timeout');
    }, AUTH_TIMEOUT_MS);
    if (head.length) client.peer.feed(head);
  }

  private async handleClientMessage(
    client: RealtimeClient,
    rawMessage: string,
  ): Promise<void> {
    let message: unknown;
    try {
      message = JSON.parse(rawMessage);
    } catch {
      client.peer.close(1007, 'Message must be valid JSON');
      return;
    }
    if (!this.isRecord(message)) {
      client.peer.close(1008, 'Invalid message');
      return;
    }

    if (!client.context) {
      if (
        client.authenticating ||
        message.type !== 'auth' ||
        typeof message.accessToken !== 'string' ||
        !message.accessToken.trim()
      ) {
        client.peer.close(
          1008,
          'Send an auth message with an accessToken first',
        );
        return;
      }
      client.authenticating = true;
      try {
        const token = message.accessToken.trim();
        const authorization = /^Bearer\s+/i.test(token)
          ? token
          : `Bearer ${token}`;
        client.authorization = authorization;
        const context =
          await this.identityAuthorizer.getCurrentContextFromAuthorization(
            authorization,
            'gateway-websocket',
          );
        if (client.peer.isClosed()) return;
        if (!context.sessionId)
          throw new Error('Identity authorization context has no sessionId.');
        client.context = context;
        if (client.authTimeout) clearTimeout(client.authTimeout);
        this.addClient(client);
        this.scheduleTokenExpiry(client, token);
        client.validationInterval = setInterval(
          () => void this.revalidateClient(client),
          AUTH_REVALIDATION_INTERVAL_MS,
        );
        client.peer.sendJson({
          type: 'ready',
          data: {
            userId: context.id,
            roles: context.roles,
            sessionId: context.sessionId,
          },
        });
      } catch (error) {
        const status =
          error &&
          typeof error === 'object' &&
          'getStatus' in error &&
          typeof (error as { getStatus?: unknown }).getStatus === 'function'
            ? (error as { getStatus: () => number }).getStatus()
            : 503;
        if (status === 401 || status === 403) {
          client.peer.sendJson({
            type: 'error',
            code: 'WS_AUTHENTICATION_FAILED',
            message:
              'Access token is invalid, expired, or its session is unavailable.',
          });
          client.peer.close(1008, 'Authentication failed');
        } else {
          client.peer.sendJson({
            type: 'error',
            code: 'IDENTITY_UNAVAILABLE',
            message:
              'Identity Service is temporarily unavailable. Reconnect and try again.',
          });
          client.peer.close(1013, 'Identity unavailable');
        }
      }
      return;
    }

    if (message.type === 'ping') {
      client.peer.sendJson({
        type: 'pong',
        timestamp: new Date().toISOString(),
      });
      return;
    }
    client.peer.sendJson({
      type: 'error',
      code: 'WS_MESSAGE_NOT_SUPPORTED',
      message:
        'Clients may authenticate and ping; business events are server-to-client only.',
    });
  }

  private async revalidateClient(client: RealtimeClient): Promise<void> {
    if (client.peer.isClosed() || !client.authorization || !client.context)
      return;
    try {
      // Periodic checks must not refresh lastUsedAt; otherwise an idle socket would bypass SESSION_TIMEOUT_MINUTES.
      const latest =
        await this.identityAuthorizer.getCurrentContextFromAuthorization(
          client.authorization,
          'gateway-websocket-revalidation',
          false,
        );
      if (client.peer.isClosed()) return;
      if (
        latest.id !== client.context.id ||
        latest.sessionId !== client.context.sessionId
      ) {
        client.peer.close(4001, 'SESSION_INVALID');
        return;
      }
      const sameRoles =
        latest.roles.length === client.context.roles.length &&
        latest.roles.every(
          (role) => client.context?.roles.includes(role) === true,
        );
      const samePermissions =
        latest.permissions.length === client.context.permissions.length &&
        latest.permissions.every(
          (permission) =>
            client.context?.permissions.includes(permission) === true,
        );
      if (!sameRoles || !samePermissions) {
        client.peer.sendJson({
          type: 'error',
          code: 'AUTHORIZATION_CHANGED',
          message:
            'Account permissions changed. Reconnect with a newly authorized session.',
        });
        client.peer.close(4002, 'AUTHORIZATION_CHANGED');
        return;
      }
      client.context = latest;
    } catch (error) {
      const status =
        error &&
        typeof error === 'object' &&
        'getStatus' in error &&
        typeof (error as { getStatus?: unknown }).getStatus === 'function'
          ? (error as { getStatus: () => number }).getStatus()
          : 503;
      if (status === 401 || status === 403)
        client.peer.close(4001, 'SESSION_INVALID');
      else client.peer.close(1013, 'IDENTITY_UNAVAILABLE');
    }
  }

  private scheduleTokenExpiry(client: RealtimeClient, token: string): void {
    try {
      const parts = token.split('.');
      if (parts.length !== 3) return;
      const payload = JSON.parse(
        Buffer.from(parts[1], 'base64url').toString('utf8'),
      ) as { exp?: unknown };
      if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp))
        return;
      const expiresAt = payload.exp * 1000;
      const delay = expiresAt - Date.now();
      if (delay <= 0) client.peer.close(4003, 'ACCESS_TOKEN_EXPIRED');
      else
        client.expiryTimeout = setTimeout(
          () => {
            if (client.peer.isClosed()) return;
            if (Date.now() >= expiresAt)
              client.peer.close(4003, 'ACCESS_TOKEN_EXPIRED');
            else this.scheduleTokenExpiry(client, token);
          },
          Math.min(delay, 2_147_000_000),
        );
    } catch {
      // The token has already been verified by Identity. An unreadable expiry claim is handled by Identity on reconnect.
    }
  }

  private addClient(client: RealtimeClient): void {
    if (!client.context) return;
    this.clients.add(client);
    const wasOnline =
      (this.clientsByUser.get(client.context.id)?.size ?? 0) > 0;
    this.addToIndex(this.clientsByUser, client.context.id, client);
    if (!wasOnline) this.lastSeenByUserId.delete(client.context.id);
    for (const role of client.context.roles)
      this.addToIndex(this.clientsByRole, role, client);
  }

  private removeClient(client: RealtimeClient): void {
    this.connections.delete(client);
    if (client.authTimeout) clearTimeout(client.authTimeout);
    if (client.expiryTimeout) clearTimeout(client.expiryTimeout);
    if (client.validationInterval) clearInterval(client.validationInterval);
    client.authorization = undefined;
    this.clients.delete(client);
    if (!client.context) return;
    const userId = client.context.id;
    this.removeFromIndex(this.clientsByUser, userId, client);
    for (const role of client.context.roles)
      this.removeFromIndex(this.clientsByRole, role, client);
    if (!(this.clientsByUser.get(userId)?.size ?? 0)) {
      if (
        this.lastSeenByUserId.size >= 10_000 &&
        !this.lastSeenByUserId.has(userId)
      ) {
        const oldestUserId = this.lastSeenByUserId.keys().next().value;
        if (oldestUserId) this.lastSeenByUserId.delete(oldestUserId);
      }
      this.lastSeenByUserId.set(userId, new Date().toISOString());
    }
  }

  private addToIndex(
    index: Map<string, Set<RealtimeClient>>,
    key: string,
    client: RealtimeClient,
  ): void {
    const group = index.get(key) ?? new Set<RealtimeClient>();
    group.add(client);
    index.set(key, group);
  }

  private removeFromIndex(
    index: Map<string, Set<RealtimeClient>>,
    key: string,
    client: RealtimeClient,
  ): void {
    const group = index.get(key);
    if (!group) return;
    group.delete(client);
    if (group.size === 0) index.delete(key);
  }

  private readAudienceStrings(
    value: unknown,
    maxItems: number,
    maxLength: number,
  ): string[] {
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.length > maxItems) this.invalidEvent();
    const values: string[] = [];
    for (const item of value) {
      if (
        typeof item !== 'string' ||
        item.length === 0 ||
        item.length > maxLength ||
        /[\r\n]/.test(item)
      )
        this.invalidEvent();
      values.push(item);
    }
    return [...new Set(values)];
  }

  private isRecord(value: unknown): value is JsonRecord {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  private invalidEvent(): never {
    throw new BadRequestException({
      code: 'REALTIME_EVENT_INVALID',
      message:
        'Invalid realtime event payload. Check event type, data size, and audience fields.',
    });
  }
}
