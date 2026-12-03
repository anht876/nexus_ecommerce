import { useState } from "react";
import type { AdminUserRecord } from "../types/adminUiType";
import type { AdminUserSort } from "../types/appType";
import { readRoute, replaceAdminListParams } from "../utils/routeUtils";

export function useUserFilterState(users: AdminUserRecord[]) {
  const route = readRoute();
  const [searchQuery, setSearchQueryState] = useState(
    route.adminUserSearch || "",
  );
  const [roleFilter, setRoleFilterState] = useState(
    route.adminUserRole || "ALL",
  );
  const [statusFilter, setStatusFilterState] = useState(
    route.adminUserStatus || "ALL",
  );
  const [sortBy, setSortBy] = useState<AdminUserSort>(
    route.adminUserSort || "NEWEST",
  );
  const [viewTab, setViewTab] = useState<"ACTIVE_USERS" | "TRASH">(
    route.adminUserTab || "ACTIVE_USERS",
  );
  const [currentPage, setCurrentPage] = useState(route.adminUserPage || 1);
  const [itemsPerPage, setItemsPerPage] = useState(route.adminUserLimit || 10);
  const updateRoute = (
    values: Parameters<typeof replaceAdminListParams>[0],
  ) => {
    replaceAdminListParams(values);
  };
  const setSearchQuery = (value: string) => {
    setSearchQueryState(value);
    setCurrentPage(1);
    updateRoute({ userSearch: value, userPage: 1 });
  };
  const setRoleFilter = (value: string) => {
    setRoleFilterState(value);
    setCurrentPage(1);
    updateRoute({ userRole: value, userPage: 1 });
  };
  const setStatusFilter = (value: string) => {
    setStatusFilterState(value);
    setCurrentPage(1);
    updateRoute({ userStatus: value, userPage: 1 });
  };
  const setSort = (value: AdminUserSort) => {
    setSortBy(value);
    updateRoute({ userSort: value });
  };
  const setTab = (value: "ACTIVE_USERS" | "TRASH") => {
    setViewTab(value);
    setCurrentPage(1);
    updateRoute({ userTab: value, userPage: 1 });
  };
  const setPage = (value: number) => {
    setCurrentPage(value);
    updateRoute({ userPage: value });
  };
  const setLimit = (value: number) => {
    setItemsPerPage(value);
    setCurrentPage(1);
    updateRoute({ userLimit: value, userPage: 1 });
  };

  return {
    searchQuery,
    setSearchQuery,
    roleFilter,
    setRoleFilter,
    statusFilter,
    setStatusFilter,
    sortBy,
    setSortBy: setSort,
    viewTab,
    setViewTab: setTab,
    currentPage,
    setCurrentPage: setPage,
    itemsPerPage,
    setItemsPerPage: setLimit,
    processedUsers: users,
    paginatedUsers: users,
  };
}

export type UserFilterState = ReturnType<typeof useUserFilterState>;
