import {
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import type { EligibilityAction, EligibilityPort } from './eligibility.port.js';

interface ProjectionRow {
  account_status: string | null;
  reputation_score: string | number | null;
  enforcement_enabled: boolean;
  min_reputation_to_bid: string | number;
  min_reputation_to_sell: string | number;
}

interface IdentityActionResult {
  eligible: boolean;
  reason: string | null;
  restrictions: Array<{
    id?: string;
    restrictionUntil?: string | null;
  }>;
}

interface IdentityPrivileges {
  userId: string;
  score: number;
  trustLevel: string;
  enforcementEnabled: boolean;
  policyThresholds: {
    minReputationToBid: number;
    minReputationToSell: number;
  };
  eligibleActions: Record<string, IdentityActionResult>;
}

@Injectable()
export class AuctionEligibilityService implements EligibilityPort {
  constructor(
    private readonly db: DataSource,
    private readonly config: ConfigService,
  ) {}

  async assertEligible(
    userId: string,
    action: EligibilityAction,
  ): Promise<void> {
    let projection = await this.readProjection(userId);
    if (
      !projection ||
      !projection.account_status ||
      projection.reputation_score === null
    ) {
      projection = await this.seedFromIdentity(userId, action);
    }

    const reject = (code: string, message: string): never => {
      throw new ForbiddenException({ code, message, action, userId });
    };
    if (projection.account_status !== 'ACTIVE') {
      reject('ACCOUNT_NOT_ACTIVE', 'Account is not active.');
    }
    if (!projection.enforcement_enabled) return;

    const [penalties] = await this.db.query(
      `SELECT penalty_id, restriction_until
       FROM auction_eligibility_penalties
       WHERE user_id = $1
         AND (restricted_actions @> $2::jsonb OR restricted_actions @> '["ALL"]'::jsonb)
         AND (restriction_until IS NULL OR restriction_until > NOW())
       ORDER BY event_at DESC LIMIT 1`,
      [userId, JSON.stringify([action])],
    );
    if (penalties) {
      reject(
        'ACTIVE_REPUTATION_PENALTY',
        'An active reputation penalty restricts this action.',
      );
    }

    const score = Number(projection.reputation_score);
    const minimum = Number(
      action === 'AUCTION.BID'
        ? projection.min_reputation_to_bid
        : projection.min_reputation_to_sell,
    );
    if (score < minimum) {
      reject(
        'MINIMUM_REPUTATION_NOT_MET',
        `Reputation score must be at least ${minimum}.`,
      );
    }
  }

  private async readProjection(userId: string): Promise<ProjectionRow | null> {
    const rows = (await this.db.query(
      `SELECT p.account_status, p.reputation_score,
              COALESCE((SELECT (c.config_value #>> '{}')::boolean
                        FROM auction_eligibility_policy c
                        WHERE c.config_key='FEATURE_REPUTATION_ENFORCEMENT'),
                       p.enforcement_enabled) AS enforcement_enabled,
              COALESCE((SELECT (c.config_value #>> '{}')::numeric
                        FROM auction_eligibility_policy c
                        WHERE c.config_key='MIN_REPUTATION_TO_BID'),
                       p.min_reputation_to_bid) AS min_reputation_to_bid,
              COALESCE((SELECT (c.config_value #>> '{}')::numeric
                        FROM auction_eligibility_policy c
                        WHERE c.config_key='MIN_REPUTATION_TO_SELL'),
                       p.min_reputation_to_sell) AS min_reputation_to_sell
       FROM auction_eligibility_projection p WHERE p.user_id = $1`,
      [userId],
    )) as ProjectionRow[];
    return rows[0] ?? null;
  }

  private async seedFromIdentity(
    userId: string,
    action: EligibilityAction,
  ): Promise<ProjectionRow> {
    const base =
      this.config.get<string>('IDENTITY_BASE_URL') ?? 'http://127.0.0.1:3101';
    const normalizedBase = base.replace(/\/+$/, '');
    const apiBase = normalizedBase.endsWith('/api/v1')
      ? normalizedBase
      : `${normalizedBase}/api/v1`;
    const secret = this.config.get<string>('GATEWAY_INTERNAL_SECRET');
    if (!secret || secret.length < 32) {
      throw new ServiceUnavailableException({
        code: 'ELIGIBILITY_DATA_UNAVAILABLE',
        message: 'Identity eligibility bootstrap is not configured.',
      });
    }

    let response: Response;
    try {
      response = await fetch(
        `${apiBase}/internal/service-auth/users/${userId}/reputation/privileges`,
        {
          headers: {
            'x-gateway-internal-key': secret,
            'x-authenticated-service': 'auction',
          },
          signal: AbortSignal.timeout(2500),
        },
      );
    } catch {
      throw new ServiceUnavailableException({
        code: 'ELIGIBILITY_DATA_UNAVAILABLE',
        message: 'Identity eligibility data is unavailable.',
      });
    }
    if (response.status === 404) {
      throw new ForbiddenException({
        code: 'USER_NOT_FOUND',
        message: 'Identity has no active account for this user.',
        action,
        userId,
      });
    }
    if (!response.ok) {
      throw new ServiceUnavailableException({
        code: 'ELIGIBILITY_DATA_UNAVAILABLE',
        message: 'Identity eligibility data is unavailable.',
      });
    }

    let snapshot: IdentityPrivileges;
    try {
      const payload = (await response.json()) as {
        data?: IdentityPrivileges | null;
      } | null;
      snapshot = payload?.data as IdentityPrivileges;
      if (
        snapshot.userId !== userId ||
        typeof snapshot.score !== 'number' ||
        typeof snapshot.enforcementEnabled !== 'boolean' ||
        !snapshot.policyThresholds ||
        !snapshot.eligibleActions
      )
        throw new Error('invalid snapshot');
    } catch {
      throw new ServiceUnavailableException({
        code: 'ELIGIBILITY_DATA_INVALID',
        message: 'Identity returned invalid eligibility data.',
      });
    }

    const status = Object.values(snapshot.eligibleActions).some(
      (result) => result.reason === 'ACCOUNT_NOT_ACTIVE',
    )
      ? 'INACTIVE'
      : 'ACTIVE';
    await this.db.query(
      `INSERT INTO auction_eligibility_projection
         (user_id, account_status, reputation_score, trust_level, enforcement_enabled,
          min_reputation_to_bid, min_reputation_to_sell)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (user_id) DO UPDATE SET
         account_status=COALESCE(auction_eligibility_projection.account_status, EXCLUDED.account_status),
         reputation_score=CASE WHEN auction_eligibility_projection.last_reputation_event_at IS NULL THEN EXCLUDED.reputation_score ELSE auction_eligibility_projection.reputation_score END,
         trust_level=CASE WHEN auction_eligibility_projection.last_reputation_event_at IS NULL THEN EXCLUDED.trust_level ELSE auction_eligibility_projection.trust_level END,
         enforcement_enabled=EXCLUDED.enforcement_enabled,
         min_reputation_to_bid=EXCLUDED.min_reputation_to_bid,
         min_reputation_to_sell=EXCLUDED.min_reputation_to_sell,
         updated_at=NOW()`,
      [
        userId,
        status,
        snapshot.score,
        snapshot.trustLevel,
        snapshot.enforcementEnabled,
        snapshot.policyThresholds.minReputationToBid,
        snapshot.policyThresholds.minReputationToSell,
      ],
    );

    for (const action of ['AUCTION.BID', 'AUCTION.CREATE'] as const) {
      const result = snapshot.eligibleActions[action];
      if (result?.reason !== 'ACTIVE_REPUTATION_PENALTY') continue;
      for (const restriction of result.restrictions ?? []) {
        const penaltyId = `seed:${userId}:${action}:${restriction.id ?? 'active'}`;
        await this.db.query(
          `INSERT INTO auction_eligibility_penalties
             (penalty_id, user_id, restricted_actions, restriction_until, event_at)
           VALUES ($1,$2,$3::jsonb,$4,NOW()) ON CONFLICT (penalty_id) DO NOTHING`,
          [
            penaltyId,
            userId,
            JSON.stringify([action]),
            restriction.restrictionUntil ?? null,
          ],
        );
      }
    }
    const seeded = await this.readProjection(userId);
    if (!seeded) {
      throw new ServiceUnavailableException({
        code: 'ELIGIBILITY_DATA_UNAVAILABLE',
        message: 'Auction could not persist Identity eligibility data.',
      });
    }
    return seeded;
  }
}
