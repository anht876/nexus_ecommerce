export {
  AuctionEntity,
  type AuctionStatus,
  type AuctionVisibility,
  type AuctionSettlementStatus,
} from './auction.entity.js';
export { AuctionSettlementEntity } from './auction-settlement.entity.js';
export { BidEntity } from './bid.entity.js';
export { OutboxEntity, type OutboxStatus } from './outbox.entity.js';
export { ProcessedMessageEntity } from './processed-message.entity.js';
export { AuctionAuditEntity } from './auction-audit.entity.js';

import { AuctionAuditEntity } from './auction-audit.entity.js';
import { AuctionEntity } from './auction.entity.js';
import { AuctionSettlementEntity } from './auction-settlement.entity.js';
import { BidEntity } from './bid.entity.js';
import { OutboxEntity } from './outbox.entity.js';
import { ProcessedMessageEntity } from './processed-message.entity.js';

export const AUCTION_ENTITIES = [
  AuctionEntity,
  AuctionSettlementEntity,
  BidEntity,
  OutboxEntity,
  ProcessedMessageEntity,
  AuctionAuditEntity,
];
