export { demoAuctions, demoReputation } from "./auctionFixtures";
export type { DemoAuction } from "../types/commerceType";

export const money = (value: number) =>
  new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  }).format(value);
