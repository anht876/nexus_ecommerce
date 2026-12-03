import type { AdminUser } from "./adminType";
import type { ReputationSummary } from "./authType";

export type SupportNavKey =
  | "support-users"
  | "support-reputation"
  | "support-sellers"
  | "support-orders"
  | "support-shipping"
  | "support-event-logs"
  | "support-profile"
  | "support-health";

export type SupportAccountStatus = "ACTIVE" | "INACTIVE" | "SUSPENDED";

export type SellerApplicationStatus =
  "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";

export type SellerApplicationApplicant = {
  id: string;
  fullName: string;
  email: string;
  status: string;
};

export type SellerApplication = {
  id: string;
  shopName: string;
  shopDescription: string | null;
  status: SellerApplicationStatus;
  submittedAt: string;
  reviewedAt: string | null;
  decisionReason: string | null;
  reviewedBy: string | null;
  createdAt: string;
  updatedAt: string;
  applicant: SellerApplicationApplicant;
};

export type SellerApplicationList = {
  items: SellerApplication[];
  status: SellerApplicationStatus;
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  empty: boolean;
};

export type PenaltyRecord = {
  id: string;
  user_id: string;
  penalty_type: string;
  reason: string | null;
  score_delta: string;
  restricted_actions: string[] | null;
  restriction_until: string | null;
  status: string;
  created_by: string | null;
  created_at: string;
};

export type RatingRecord = {
  id: string;
  transaction_type: string;
  transaction_id: string;
  rater_user_id: string;
  rated_user_id: string;
  score: number;
  comment: string | null;
  status: string;
  dispute_id: string | null;
  submitted_at: string;
  updated_at: string;
};

export type AdjustmentRecord = {
  id: string;
  user_id: string;
  adjusted_by: string | null;
  delta: string;
  reason: string | null;
  created_at: string;
};

export type ReputationDetail = {
  summary: ReputationSummary;
  ratings: RatingRecord[];
  penalties: PenaltyRecord[];
  adjustments: AdjustmentRecord[];
};

export type PenaltyList = {
  items: PenaltyRecord[];
  empty: boolean;
};

export type IdentityHealth = {
  service: string;
  status: string;
  database: string;
  checkedAt: string;
};

export type SupportUserQuery = {
  search: string;
  status: string;
  gender: string;
  sortBy: "fullName" | "email" | "phone" | "createdAt" | "status";
  sortOrder: "ASC" | "DESC";
  page: number;
  limit: number;
};

export type SupportUserPage = {
  items: AdminUser[];
  total: number;
  totalPages: number;
};

export type SupportEditUserForm = {
  fullName: string;
  email: string;
  gender: string;
  dateOfBirth: string;
  address: string;
};
