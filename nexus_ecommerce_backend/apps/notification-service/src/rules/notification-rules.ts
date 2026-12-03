import type { ZodTypeAny } from 'zod';
import {
  AuctionWonPayloadV1Schema,
  OrderPaidPayloadV1Schema,
  OutbidPayloadV1Schema,
} from '@nexus/event-bus';
import {
  EVENT_TO_NOTIFICATION_TYPE,
  type NotificationType,
} from '../preferences/preference.constants.js';

/**
 * Event-to-notification rules (NEB-73), requirement 1: the mapping table
 * event -> notification type -> recipients -> content, as DATA so adding a
 * rule never touches engine code. Channels are deliberately NOT part of the
 * rule: ChannelRoutingService decides them per user from the notification
 * type (preferences, mandatory types, global switches), and the email
 * template is resolved by the adapter from the same type key (NEB-75).
 *
 * Activation policy (agreed with the user for this ticket): a rule is ACTIVE
 * only when its event has a REAL (non-stub) v1 payload schema in
 * libs/event-bus whose fields contractually guarantee every recipient. The
 * other mapped events stay NEEDS CONFIRMATION: their registry definitions are
 * stubs (only the primary object id is validated), so no recipient field can
 * be relied on and no value may be guessed. Activating one requires defining
 * the real payload schema in the shared registry, clearing the stub flag and
 * getting the change approved (CLAUDE.md stub rule). Inactive rules get NO
 * handler; their messages are dead-lettered by the consumer (preserved for
 * replay) until the contract is approved.
 *
 * Content templates are Vietnamese (matches EMAIL_DEFAULT_LOCALE=vi) and use
 * {field} placeholders resolved from the validated payload only: ids, decimal
 * strings and ISO timestamps — never emails, phones or addresses. Money stays
 * a string end to end (never float). Titles are truncated to the 200-char
 * column at render time.
 */

export type NotificationRuleStatus = 'ACTIVE' | 'NEEDS_CONFIRMATION';

/** One recipient produced from one event (an event may yield several). */
export interface NotificationRecipientRule {
  /** Recipient role, for logs and tests (never user-facing). */
  readonly role: 'PREVIOUS_BIDDER' | 'WINNER' | 'SELLER' | 'BUYER';
  /** Payload field (UUID string) carrying this recipient's user id. */
  readonly field: string;
  readonly titleTemplate: string;
  readonly contentTemplate: string;
}

export interface NotificationRule {
  readonly eventType: string;
  /** Resolved from EVENT_TO_NOTIFICATION_TYPE (the NEB-74 contract). */
  readonly notificationType: NotificationType;
  readonly status: NotificationRuleStatus;
  /** Real v1 payload schema; present for ACTIVE rules only (defensive parse). */
  readonly payloadSchema?: ZodTypeAny;
  /** Recipient extraction + content; present for ACTIVE rules only. */
  readonly recipients?: readonly NotificationRecipientRule[];
  /** Why an inactive rule cannot be activated yet (NEEDS CONFIRMATION). */
  readonly note?: string;
}

const STUB_RECIPIENT_NOTE =
  'NEEDS CONFIRMATION: payload contract is a registry stub (only the primary object id is validated), so no recipient field is guaranteed. Activation requires an approved real v1 schema in @nexus/event-bus (stub flag cleared). Until then the event has no handler and is dead-lettered for replay.';

/** Fails fast at module load when a rule has no mapping entry (config drift). */
function typeFor(eventType: string): NotificationType {
  const type = EVENT_TO_NOTIFICATION_TYPE[eventType];
  if (!type) {
    throw new Error(
      `Notification rule for "${eventType}" has no EVENT_TO_NOTIFICATION_TYPE entry.`,
    );
  }
  return type;
}

function activeRule(
  eventType: string,
  payloadSchema: ZodTypeAny,
  recipients: readonly NotificationRecipientRule[],
): NotificationRule {
  return {
    eventType,
    notificationType: typeFor(eventType),
    status: 'ACTIVE',
    payloadSchema,
    recipients,
  };
}

function pendingRule(eventType: string): NotificationRule {
  return {
    eventType,
    notificationType: typeFor(eventType),
    status: 'NEEDS_CONFIRMATION',
    note: STUB_RECIPIENT_NOTE,
  };
}

/**
 * The full rule table: one entry per event mapped in
 * EVENT_TO_NOTIFICATION_TYPE (21 events). Order follows the mapping.
 */
export const NOTIFICATION_RULES: readonly NotificationRule[] = [
  // ----- ACTIVE: real v1 schemas with contractual recipient fields -----
  activeRule('Outbid', OutbidPayloadV1Schema, [
    {
      role: 'PREVIOUS_BIDDER',
      field: 'previousBidderId',
      titleTemplate: 'Bạn đã bị vượt giá',
      contentTemplate:
        'Bạn vừa bị vượt giá ở phiên đấu giá {auctionId}. Giá mới: {newBidAmount} {currency}. Hãy đặt giá cao hơn để tiếp tục dẫn đầu.',
    },
  ]),
  activeRule('AuctionWon', AuctionWonPayloadV1Schema, [
    {
      role: 'WINNER',
      field: 'winnerId',
      titleTemplate: 'Chúc mừng bạn thắng đấu giá',
      contentTemplate:
        'Bạn đã thắng phiên đấu giá {auctionId} với giá {finalPrice} {currency}. Vui lòng hoàn tất thanh toán trước {paymentDeadline}.',
    },
    {
      role: 'SELLER',
      field: 'sellerId',
      titleTemplate: 'Phiên đấu giá của bạn đã kết thúc',
      contentTemplate:
        'Sản phẩm của bạn ở phiên đấu giá {auctionId} đã được bán với giá {finalPrice} {currency}.',
    },
  ]),
  activeRule('OrderPaid', OrderPaidPayloadV1Schema, [
    {
      role: 'BUYER',
      field: 'buyerId',
      titleTemplate: 'Thanh toán thành công',
      contentTemplate:
        'Đơn hàng {orderId} đã được thanh toán thành công với số tiền {amount} {currency}.',
    },
  ]),

  // ----- NEEDS CONFIRMATION: stub payload contracts (no handler) -----
  // Commerce orders (stubs validate orderId only).
  pendingRule('OrderCreated'),
  pendingRule('OrderCancelled'),
  pendingRule('OrderRefundRequested'),
  pendingRule('OrderRefundCompleted'),
  pendingRule('OrderPaymentFailed'),
  // Auction (stubs validate auctionId only).
  pendingRule('AuctionPaymentTimeout'),
  pendingRule('AuctionCancelled'),
  pendingRule('AuctionFailed'),
  // Fulfillment shipments (stubs validate shipmentId only).
  pendingRule('ShipmentCreated'),
  pendingRule('ShipmentPickedUp'),
  pendingRule('ShipmentInTransit'),
  pendingRule('ShipmentDelivered'),
  pendingRule('ShipmentFailed'),
  pendingRule('ShipmentReturned'),
  // Identity / reputation (stubs validate userId only; deferred by decision:
  // activation still requires an approved real schema).
  pendingRule('UserPasswordReset'),
  pendingRule('UserPasswordChanged'),
  pendingRule('TrustLevelChanged'),
  pendingRule('ReputationPenaltyApplied'),
];

/** Rules with an approved real contract; one handler is registered per rule. */
export const ACTIVE_NOTIFICATION_RULES: readonly NotificationRule[] =
  NOTIFICATION_RULES.filter((rule) => rule.status === 'ACTIVE');

/** Lookup by eventType (unique: enforced by the spec covering this table). */
export const NOTIFICATION_RULES_BY_EVENT: ReadonlyMap<
  string,
  NotificationRule
> = new Map(NOTIFICATION_RULES.map((rule) => [rule.eventType, rule]));
