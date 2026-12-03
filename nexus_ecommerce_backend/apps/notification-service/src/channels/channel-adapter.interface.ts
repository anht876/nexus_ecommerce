import type { NotificationChannel } from '../preferences/preference.constants.js';

/**
 * Common channel adapter contract (NEB-76). Every delivery channel
 * implements this interface; new channels are added by registering another
 * adapter provider (NEB-75 adds EMAIL) without touching routing, dispatch or
 * the registry core.
 */

/**
 * One delivery target resolved by the dispatch service. For PUSH this is one
 * device of the user: `value` is the decrypted FCM registration token and
 * `correlationKey` its sha256 (the stable identity persisted in
 * delivery_attempt_devices — raw tokens are never persisted there).
 * `value` lives in memory only and must never be logged.
 */
export interface ChannelTarget {
  /** Source row id (device_tokens.id for PUSH); null when not row-backed. */
  id: string | null;
  /** Stable per-target key used for retry deduplication. */
  correlationKey: string;
  /** Delivery material (decrypted token for PUSH). Sensitive. */
  value: string;
}

/** Per-target outcome of one send. */
export interface DeviceDeliveryResult {
  targetId: string | null;
  correlationKey: string;
  status: 'SENT' | 'FAILED';
  /** Normalized error code (see delivery-error-classifier); null when SENT. */
  errorCode: string | null;
}

export interface ChannelSendRequest {
  notificationId: string;
  userId: string | null;
  /** notifications.type — the stable NEB-74 type key. */
  notificationType: string;
  content: string;
  /** Optional display title; adapters fall back to the type. */
  title: string | null;
  traceId: string | null;
  /** Targets resolved by dispatch (retry-aware). May be empty. */
  targets: readonly ChannelTarget[];
}

export interface ChannelSendResult {
  /** Per-target outcomes; empty when the send failed before any target call. */
  deviceResults: readonly DeviceDeliveryResult[];
  /**
   * Aggregate-level normalized error code when no per-target send happened
   * (PUSH_NO_DEVICES, PUSH_NOT_CONFIGURED, ...). Null/absent when targets
   * were sent to; per-target codes then live in deviceResults.
   */
  errorCode?: string | null;
}

export interface ChannelAdapter {
  readonly channel: NotificationChannel;
  /**
   * Sends to every target and reports per-target results. Implementations
   * must normalize provider errors to the shared error-code vocabulary and
   * must never log raw tokens or raw provider error messages.
   */
  send(request: ChannelSendRequest): Promise<ChannelSendResult>;
}
