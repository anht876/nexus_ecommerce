import { commerceClient } from "./axiosConfig";
import type { ApiEnvelope } from "../types/apiType";
import type {
  Auction,
  AuctionApiRow,
  AuctionBid,
  AuctionPage,
  CreateAuctionRequest,
  PlaceBidRequest,
  UpdateAuctionRequest,
} from "../types/auctionType";

const valueOf = <T>(body: ApiEnvelope<T> | T): T => {
  if (
    typeof body === "object" &&
    body !== null &&
    "data" in body &&
    !("page" in body)
  ) {
    return (body.data as T) ?? (body as T);
  }
  return body as T;
};

const requiredText = (value: unknown, field: string): string => {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`AUCTION_INVALID_${field.toUpperCase()}`);
  }
  return value;
};

const moneyValue = (value: unknown, field: string): number => {
  if (value === null || value === undefined || value === "") {
    throw new Error(`AUCTION_INVALID_${field.toUpperCase()}`);
  }
  const amount = Number(value);
  if (!Number.isFinite(amount)) {
    throw new Error(`AUCTION_INVALID_${field.toUpperCase()}`);
  }
  return amount;
};

const enumValue = <T extends string>(
  value: unknown,
  values: readonly T[],
  field: string,
): T => {
  if (typeof value !== "string" || !values.includes(value as T)) {
    throw new Error(`AUCTION_INVALID_${field.toUpperCase()}`);
  }
  return value as T;
};

const singleAuctionOf = (
  body:
    | ApiEnvelope<AuctionApiRow | AuctionApiRow[]>
    | AuctionApiRow
    | AuctionApiRow[],
): AuctionApiRow => {
  const value = valueOf(body);
  if (!Array.isArray(value)) return value;
  if (value.length !== 1) {
    throw new Error("AUCTION_INVALID_SINGLE_RESPONSE");
  }
  return value[0];
};

const mapAuction = (row: AuctionApiRow): Auction => ({
  id: requiredText(row.id, "id"),
  auctionCode: row.auction_code,
  productId: requiredText(row.product_id, "product_id"),
  skuId:
    typeof row.sku_id === "string" && row.sku_id.trim() ? row.sku_id : null,
  sellerId: requiredText(row.seller_id, "seller_id"),
  startingPrice: moneyValue(row.starting_price, "starting_price"),
  bidIncrement: moneyValue(row.bid_increment, "bid_increment"),
  startAt: requiredText(row.start_at, "start_at"),
  endAt: requiredText(row.end_at, "end_at"),
  status: enumValue(
    row.status,
    ["DRAFT", "SCHEDULED", "ACTIVE", "ENDED", "CANCELLED", "SETTLED"],
    "status",
  ),
  visibility: enumValue(row.visibility, ["PUBLIC", "RESTRICTED"], "visibility"),
  currentHighestBid: moneyValue(
    row.current_highest_bid ?? row.starting_price,
    "current_highest_bid",
  ),
  highestBidderId: row.highest_bidder_id,
  winnerId: row.winner_id,
  finalPrice:
    row.final_price === null || row.final_price === undefined
      ? null
      : moneyValue(row.final_price, "final_price"),
  settledAt: row.settled_at ?? null,
});

const mapBid = (row: AuctionBid): AuctionBid => ({
  ...row,
  amount: Number(row.amount),
});

const pageOf = <T>(body: ApiEnvelope<AuctionPage<T>> | AuctionPage<T>) => {
  const page = valueOf(body);
  if (!page || !("data" in page)) {
    throw new Error("AUCTION_INVALID_PAGE_RESPONSE");
  }
  if (page.data !== "No Data" && !Array.isArray(page.data)) {
    throw new Error("AUCTION_INVALID_PAGE_RESPONSE");
  }
  return page.data === "No Data"
    ? { ...page, data: [] as T[] }
    : { ...page, data: page.data as T[] };
};

export const listAuctions = (params?: Record<string, string | number>) =>
  commerceClient
    .get<ApiEnvelope<AuctionPage<AuctionApiRow>>>("/auctions", { params })
    .then((response) => {
      const page = pageOf(response.data);
      return { ...page, data: page.data.map(mapAuction) };
    });

export const getAuction = (id: string) =>
  commerceClient
    .get<ApiEnvelope<AuctionApiRow | AuctionApiRow[]>>(`/auctions/${id}`)
    .then((response) => mapAuction(singleAuctionOf(response.data)));

export const listAuctionBids = (id: string, page = 1, limit = 50) =>
  commerceClient
    .get<ApiEnvelope<AuctionPage<AuctionBid>>>(`/auctions/${id}/bids`, {
      params: { page, limit },
    })
    .then((response) => {
      const result = pageOf(response.data);
      return { ...result, data: result.data.map(mapBid) };
    });

export const placeBid = (
  id: string,
  payload: PlaceBidRequest,
  idempotencyKey: string = crypto.randomUUID(),
) =>
  commerceClient
    .post<ApiEnvelope<AuctionBid> | AuctionBid>(
      `/auctions/${id}/bids`,
      payload,
      { headers: { "Idempotency-Key": idempotencyKey } },
    )
    .then((response) => mapBid(valueOf(response.data)));

export const createAuction = (payload: CreateAuctionRequest) =>
  commerceClient
    .post<ApiEnvelope<AuctionApiRow | AuctionApiRow[]>>("/auctions", payload)
    .then((response) => mapAuction(singleAuctionOf(response.data)));

export const listSellerAuctions = (sellerId: string) =>
  listAuctions({ sellerId, limit: 100 });

export const updateAuction = (id: string, payload: UpdateAuctionRequest) =>
  commerceClient
    .put<ApiEnvelope<AuctionApiRow | AuctionApiRow[]>>(
      `/auctions/${id}`,
      payload,
    )
    .then((response) => mapAuction(singleAuctionOf(response.data)));

export const cancelAuction = (id: string) =>
  commerceClient
    .post<ApiEnvelope<AuctionApiRow | AuctionApiRow[]>>(
      `/auctions/${id}/cancel`,
    )
    .then((response) => mapAuction(singleAuctionOf(response.data)));

export const adminCancelAuction = (id: string) =>
  commerceClient
    .post<ApiEnvelope<AuctionApiRow | AuctionApiRow[]>>(
      `/auctions/${id}/admin-cancel`,
    )
    .then((response) => mapAuction(singleAuctionOf(response.data)));

export const inviteAuctionUsers = (id: string, userIds: string[]) =>
  commerceClient.post(`/auctions/${encodeURIComponent(id)}/invitations`, {
    userIds,
  });
export const removeAuctionInvitation = (id: string, userId: string) =>
  commerceClient.post(
    `/auctions/${encodeURIComponent(id)}/invitations/${encodeURIComponent(userId)}/remove`,
  );
