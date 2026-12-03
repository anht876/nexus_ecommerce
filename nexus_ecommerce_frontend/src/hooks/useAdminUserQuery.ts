import { useEffect, useState } from "react";
import { listAdminUsers } from "../api/adminApi";
import type { AdminUser, AdminUserQuery } from "../types/adminType";
import type { AdminUserRecord } from "../types/adminUiType";
import type { AdminUserSort } from "../types/appType";
import { mapAdminUser } from "../utils/adminUsersHelpers";
import { describeApiError } from "../utils/supportMessages";

type Props = {
  searchQuery: string;
  roleFilter: string;
  statusFilter: string;
  viewTab: "ACTIVE_USERS" | "TRASH";
  currentPage: number;
  itemsPerPage: number;
  sortBy: AdminUserSort;
};

export function useAdminUserQuery({
  searchQuery,
  roleFilter,
  statusFilter,
  viewTab,
  currentPage,
  itemsPerPage,
  sortBy,
}: Props) {
  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [totalPages, setTotalPages] = useState(1);
  const [trashTotal, setTrashTotal] = useState(0);
  const [debouncedSearch, setDebouncedSearch] = useState(searchQuery);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const reloadUsers = () => {
    setLoading(true);
    setLoadError(null);
    const query: AdminUserQuery = {
      page: roleFilter === "ALL" ? currentPage : 1,
      limit: itemsPerPage,
      search: debouncedSearch || undefined,
      status:
        viewTab === "TRASH"
          ? "DELETED"
          : statusFilter !== "ALL"
            ? statusFilter
            : undefined,
      sortBy:
        sortBy === "NAME_ASC" || sortBy === "NAME_DESC"
          ? "fullName"
          : sortBy === "SESSIONS_DESC"
            ? undefined
            : "createdAt",
      sortOrder: sortBy === "OLDEST" || sortBy === "NAME_ASC" ? "ASC" : "DESC",
    };
    listAdminUsers(query)
      .then((firstPage) => {
        if (roleFilter === "ALL") {
          return {
            items: firstPage.items,
            total: firstPage.pagination.total ?? firstPage.items.length,
            totalPages: firstPage.pagination.totalPages ?? 1,
          };
        }

        const serverTotalPages = firstPage.pagination.totalPages ?? 1;
        const remainingPages = Array.from(
          { length: Math.max(0, serverTotalPages - 1) },
          (_, index) =>
            listAdminUsers({
              ...query,
              page: index + 2,
            }),
        );

        return Promise.all([
          Promise.resolve(firstPage),
          ...remainingPages,
        ]).then((pages) => ({
          items: pages.flatMap((page) =>
            page.items.filter((user) => user.roles?.includes(roleFilter)),
          ),
          total: pages.reduce(
            (count, page) =>
              count +
              page.items.filter((user) => user.roles?.includes(roleFilter))
                .length,
            0,
          ),
          totalPages: serverTotalPages,
        }));
      })
      .then(({ items, total, totalPages }) => {
        const filteredTotalPages =
          roleFilter === "ALL"
            ? Math.max(1, totalPages)
            : Math.max(1, Math.ceil(total / itemsPerPage));
        const safePage = Math.min(currentPage, filteredTotalPages);
        const visibleItems =
          roleFilter === "ALL"
            ? items
            : items.slice(
                (safePage - 1) * itemsPerPage,
                safePage * itemsPerPage,
              );

        setUsers(
          visibleItems.map((user) => ({
            ...mapAdminUser(user, roleFilter),
            isDeleted: user.status === "DELETED",
          })),
        );
        setTotalPages(filteredTotalPages);
        setTrashTotal(viewTab === "TRASH" ? total : 0);
      })
      .catch((error) => {
        setLoadError(
          describeApiError(
            error,
            "Không thể tải danh sách người dùng. Vui lòng thử lại.",
          ),
        );
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    reloadUsers();
  }, [
    currentPage,
    itemsPerPage,
    viewTab,
    statusFilter,
    roleFilter,
    sortBy,
    debouncedSearch,
  ]);

  return {
    users,
    setUsers,
    loading,
    loadError,
    totalPages,
    trashTotal,
    reloadUsers,
  };
}
