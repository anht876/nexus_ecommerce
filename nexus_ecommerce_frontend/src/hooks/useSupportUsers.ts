import { useCallback, useEffect, useState } from "react";
import { listAdminUsers } from "../api/adminApi";
import type { AdminUser, AdminUserQuery } from "../types/adminType";
import type { SupportUserQuery } from "../types/supportType";
import { describeApiError } from "../utils/supportMessages";
import { useToast } from "../components/ToastProvider";

const initialQuery: SupportUserQuery = {
  search: "",
  status: "ALL",
  gender: "ALL",
  sortBy: "fullName",
  sortOrder: "ASC",
  page: 1,
  limit: 10,
};

function toApiQuery(query: SupportUserQuery): AdminUserQuery {
  const payload: AdminUserQuery = {
    page: query.page,
    limit: query.limit,
    sortBy: query.sortBy,
    sortOrder: query.sortOrder,
  };
  if (query.search.trim()) payload.search = query.search.trim();
  if (query.status !== "ALL") payload.status = query.status;
  if (query.gender !== "ALL") payload.gender = query.gender;
  return payload;
}

export function useSupportUsers() {
  const { error: showError } = useToast();
  const [query, setQuery] = useState<SupportUserQuery>(initialQuery);
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [items, setItems] = useState<AdminUser[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    const timeout = window.setTimeout(
      () => setDebouncedSearch(query.search),
      350,
    );
    return () => window.clearTimeout(timeout);
  }, [query.search]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    listAdminUsers(toApiQuery({ ...query, search: debouncedSearch }))
      .then((result) => {
        if (!active) return;
        setItems(result.items || []);
        setTotal(result.pagination?.total ?? result.items?.length ?? 0);
        setTotalPages(
          result.pagination?.totalPages ??
            Math.max(
              1,
              Math.ceil(
                (result.pagination?.total ?? result.items?.length ?? 0) /
                  query.limit,
              ),
            ),
        );
      })
      .catch((requestError) => {
        if (!active) return;
        setItems([]);
        setTotal(0);
        setTotalPages(1);
        const message = describeApiError(
          requestError,
          "Không tải được danh sách người dùng. Vui lòng thử lại.",
        );
        setError(message);
        showError(message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [
    debouncedSearch,
    query.status,
    query.gender,
    query.sortBy,
    query.sortOrder,
    query.page,
    query.limit,
    reloadToken,
    showError,
  ]);

  const patchQuery = useCallback((patch: Partial<SupportUserQuery>) => {
    setQuery((previous) => {
      const resetsPage = Object.keys(patch).some((key) => key !== "page");
      return {
        ...previous,
        ...patch,
        page: patch.page ?? (resetsPage ? 1 : previous.page),
      };
    });
  }, []);

  const resetFilters = useCallback(() => setQuery(initialQuery), []);
  const reload = useCallback(() => setReloadToken((token) => token + 1), []);

  const replaceItem = useCallback((updated: AdminUser) => {
    setItems((previous) =>
      previous.map((item) => (item.id === updated.id ? updated : item)),
    );
  }, []);

  return {
    query,
    items,
    total,
    totalPages,
    loading,
    error,
    patchQuery,
    resetFilters,
    reload,
    replaceItem,
  };
}
