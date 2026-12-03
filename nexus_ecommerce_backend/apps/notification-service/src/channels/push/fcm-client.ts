import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getMessaging, type Messaging } from 'firebase-admin/messaging';

/**
 * Thin firebase-admin wrapper (NEB-76). Everything above this layer programs
 * against the FcmClient interface, so unit and integration tests fake FCM at
 * this boundary and never touch the network.
 *
 * Credentials come from environment only (FCM_PROJECT_ID, FCM_CLIENT_EMAIL,
 * FCM_PRIVATE_KEY — the service-account triple; the private key is the PEM
 * with \n escapes on one line). Initialization is LAZY (first send): missing
 * credentials must never crash bootstrap; callers check fcmCredentialsFromEnv
 * first and record a permanent PUSH_NOT_CONFIGURED failure instead.
 */

export const FCM_CLIENT = 'FCM_CLIENT';

/** sendEachForMulticast accepts at most 500 tokens per call. */
export const FCM_MULTICAST_LIMIT = 500;

/** Named app so repeated lazy init (tests, hot restarts) cannot collide. */
const FIREBASE_APP_NAME = 'nexus-notification-fcm';

export interface FcmCredentials {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

export interface FcmMessage {
  title: string;
  body: string;
  /** Data payload values must be strings (FCM requirement). */
  data?: Record<string, string>;
}

export interface FcmTokenResult {
  success: boolean;
  /** Raw firebase-admin error.code (messaging/...); normalized by the adapter. */
  errorCode?: string | undefined;
}

export interface FcmClient {
  /** Sends to up to FCM_MULTICAST_LIMIT tokens; returns one result per token, in order. */
  sendMulticast(
    tokens: readonly string[],
    message: FcmMessage,
  ): Promise<FcmTokenResult[]>;
}

export const FCM_ENV = {
  projectId: 'FCM_PROJECT_ID',
  clientEmail: 'FCM_CLIENT_EMAIL',
  privateKey: 'FCM_PRIVATE_KEY',
} as const;

/** Returns the credentials when ALL three env vars are present, else null. */
export function fcmCredentialsFromEnv(
  config: ConfigService,
): FcmCredentials | null {
  const projectId = config.get<string>(FCM_ENV.projectId);
  const clientEmail = config.get<string>(FCM_ENV.clientEmail);
  const privateKey = config.get<string>(FCM_ENV.privateKey);
  if (!projectId || !clientEmail || !privateKey) return null;
  return {
    projectId,
    clientEmail,
    // Service-account keys are distributed as single-line env values with
    // literal \n escapes.
    privateKey: privateKey.replace(/\\n/g, '\n'),
  };
}

/** Pure response mapping, exported for unit tests. */
export function mapMulticastResponses(
  responses: ReadonlyArray<{
    success: boolean;
    error?: { code?: string } | undefined;
  }>,
): FcmTokenResult[] {
  return responses.map((response) =>
    response.success
      ? { success: true }
      : { success: false, errorCode: response.error?.code },
  );
}

@Injectable()
export class FirebaseAdminFcmClient implements FcmClient {
  private messaging: Messaging | undefined;

  constructor(private readonly config: ConfigService) {}

  async sendMulticast(
    tokens: readonly string[],
    message: FcmMessage,
  ): Promise<FcmTokenResult[]> {
    if (tokens.length === 0) return [];
    if (tokens.length > FCM_MULTICAST_LIMIT) {
      throw new Error(
        `FCM multicast accepts at most ${FCM_MULTICAST_LIMIT} tokens per call; the caller must chunk larger sets.`,
      );
    }
    const response = await this.ensureMessaging().sendEachForMulticast({
      tokens: [...tokens],
      notification: { title: message.title, body: message.body },
      ...(message.data ? { data: message.data } : {}),
    });
    return mapMulticastResponses(response.responses);
  }

  private ensureMessaging(): Messaging {
    if (!this.messaging) {
      const credentials = fcmCredentialsFromEnv(this.config);
      if (!credentials) {
        throw new Error(
          'FCM is not configured: set FCM_PROJECT_ID, FCM_CLIENT_EMAIL and FCM_PRIVATE_KEY.',
        );
      }
      const app =
        getApps().find((candidate) => candidate.name === FIREBASE_APP_NAME) ??
        initializeApp({ credential: cert(credentials) }, FIREBASE_APP_NAME);
      this.messaging = getMessaging(app);
    }
    return this.messaging;
  }
}
