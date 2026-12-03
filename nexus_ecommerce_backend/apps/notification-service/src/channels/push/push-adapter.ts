import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
// DeviceTokensService must be a value import: emitDecoratorMetadata needs the
// runtime class for NestJS constructor injection (a type-only import leaves
// the design:paramtypes entry undefined and DI fails at module init).
import { DeviceTokensService } from '../../device-tokens/device-tokens.service.js';
import type {
  ChannelAdapter,
  ChannelSendRequest,
  ChannelSendResult,
  ChannelTarget,
  DeviceDeliveryResult,
} from '../channel-adapter.interface.js';
import {
  FCM_CLIENT,
  FCM_MULTICAST_LIMIT,
  fcmCredentialsFromEnv,
  type FcmClient,
  type FcmMessage,
} from './fcm-client.js';
import {
  TOKEN_REMOVAL_ERROR_CODES,
  normalizeFcmErrorCode,
} from './fcm-error-codes.js';

/**
 * PUSH channel adapter (NEB-76): real-time auction/order updates per SRS.
 *
 * Sends one FCM multicast per 500-token chunk (provider limit) and reports a
 * per-token result for every target. Tokens are removed from device_tokens
 * ONLY on token-specific confirmations of death (UNREGISTERED,
 * INVALID_REGISTRATION_TOKEN — see fcm-error-codes.ts); generic
 * INVALID_ARGUMENT / SENDER_ID_MISMATCH / THIRD_PARTY_AUTH_ERROR keep the
 * rows because they can be caused by our payload or credentials.
 *
 * This adapter never logs: raw tokens and raw provider messages must not
 * reach logs; dispatch persists only normalized codes and counts.
 */
@Injectable()
export class PushChannelAdapter implements ChannelAdapter {
  readonly channel = 'PUSH' as const;

  constructor(
    @Inject(FCM_CLIENT) private readonly fcm: FcmClient,
    private readonly config: ConfigService,
    private readonly deviceTokens: DeviceTokensService,
  ) {}

  async send(request: ChannelSendRequest): Promise<ChannelSendResult> {
    if (request.targets.length === 0) {
      // Nothing to deliver to: permanent (retry cannot invent a device).
      return { deviceResults: [], errorCode: 'PUSH_NO_DEVICES' };
    }
    if (!fcmCredentialsFromEnv(this.config)) {
      // Operational misconfiguration: permanent, tokens are kept.
      return { deviceResults: [], errorCode: 'PUSH_NOT_CONFIGURED' };
    }

    const message: FcmMessage = {
      title: request.title ?? request.notificationType,
      body: request.content,
      data: buildDataPayload(request),
    };

    const deviceResults: DeviceDeliveryResult[] = [];
    const deadTokenSha256 = new Set<string>();
    for (const chunk of chunkTargets(request.targets, FCM_MULTICAST_LIMIT)) {
      const perToken = await this.fcm.sendMulticast(
        chunk.map((target) => target.value),
        message,
      );
      chunk.forEach((target, index) => {
        const tokenResult = perToken[index];
        if (tokenResult?.success) {
          deviceResults.push({
            targetId: target.id,
            correlationKey: target.correlationKey,
            status: 'SENT',
            errorCode: null,
          });
          return;
        }
        const errorCode = normalizeFcmErrorCode(tokenResult?.errorCode);
        deviceResults.push({
          targetId: target.id,
          correlationKey: target.correlationKey,
          status: 'FAILED',
          errorCode,
        });
        if (TOKEN_REMOVAL_ERROR_CODES.has(errorCode)) {
          deadTokenSha256.add(target.correlationKey);
        }
      });
    }

    if (deadTokenSha256.size > 0) {
      await this.deviceTokens.removeBySha256Many([...deadTokenSha256]);
    }
    return { deviceResults, errorCode: null };
  }
}

/** FCM data payload: strings only; no sensitive values, no raw tokens. */
function buildDataPayload(request: ChannelSendRequest): Record<string, string> {
  const data: Record<string, string> = {
    notificationId: request.notificationId,
    type: request.notificationType,
  };
  if (request.traceId) data.traceId = request.traceId;
  return data;
}

/** Pure chunking helper (FCM multicast limit), exported for unit tests. */
export function chunkTargets(
  targets: readonly ChannelTarget[],
  size: number,
): ChannelTarget[][] {
  const chunks: ChannelTarget[][] = [];
  for (let start = 0; start < targets.length; start += size) {
    chunks.push(targets.slice(start, start + size));
  }
  return chunks;
}
