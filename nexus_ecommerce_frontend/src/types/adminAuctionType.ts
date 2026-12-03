import type { Auction, AuctionStatus } from "./auctionType";

export type AdminAuctionStatusFilter = "ALL" | AuctionStatus;

export type AdminAuctionRow = Auction & {
  mock?: boolean;
};
