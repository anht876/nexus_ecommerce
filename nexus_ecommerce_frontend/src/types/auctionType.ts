export type AuctionStatus =
  "DRAFT" | "SCHEDULED" | "ACTIVE" | "ENDED" | "CANCELLED" | "SETTLED";

export type AuctionStatusFilter = "ALL" | AuctionStatus;

export type AuctionSortOption = "NEWEST" | "START_SOONEST" | "END_SOONEST";

export type AuctionVisibility = "PUBLIC" | "RESTRICTED";

export interface AuctionApiRow {
  id: string;
  auction_code?: string;
  product_id: string;
  sku_id?: string | null;
  seller_id: string;
  starting_price: string;
  bid_increment: string;
  start_at: string;
  end_at: string;
  status: AuctionStatus;
  visibility: AuctionVisibility;
  current_highest_bid?: string | null;
  highest_bidder_id?: string | null;
  winner_id?: string | null;
  final_price?: string | null;
  settled_at?: string | null;
}

export interface Auction {
  id: string;
  auctionCode?: string;
  productId: string;
  skuId: string | null;
  sellerId: string;
  startingPrice: number;
  bidIncrement: number;
  startAt: string;
  endAt: string;
  status: AuctionStatus;
  visibility: AuctionVisibility;
  currentHighestBid: number;
  highestBidderId?: string | null;
  winnerId?: string | null;
  finalPrice?: number | null;
  settledAt?: string | null;
}

export interface AuctionBid {
  id: string;
  auctionId: string;
  bidderId: string;
  bidderAlias?: string | null;
  amount: number;
  placedAt: string;
}

export interface AuctionPage<T> {
  data: T[] | "No Data";
  page: number;
  limit: number;
}

export interface PlaceBidRequest {
  amount: string;
}

export interface CreateAuctionRequest {
  productId: string;
  skuId: string;
  startingPrice: string;
  bidIncrement: string;
  startAt: string;
  endAt: string;
  visibility: AuctionVisibility;
  invitedUserIds?: string[];
}

export type UpdateAuctionRequest = Partial<
  Omit<CreateAuctionRequest, "productId" | "skuId">
>;
