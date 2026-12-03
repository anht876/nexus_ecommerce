import { useCallback, useEffect, useState } from "react";
import { listAdminPrivileges, listAdminRoles } from "../api/adminApi";
import type { AdminRoleQuery } from "../types/adminType";
import type {
  PrivilegePermission,
  SystemRoleDefinition,
} from "../types/adminUiType";
import { mapAdminPrivilege, mapAdminRole } from "../utils/adminRolesHelpers";

type Props = Pick<AdminRoleQuery, "search" | "sortBy" | "sortOrder">;

export function useAdminRoleQuery({
  search = "",
  sortBy = "name",
  sortOrder = "ASC",
}: Props) {
  const [roles, setRoles] = useState<SystemRoleDefinition[]>([]);
  const [allPermissions, setAllPermissions] = useState<PrivilegePermission[]>(
    [],
  );
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [debouncedSearch, setDebouncedSearch] = useState(search);

  useEffect(() => {
    const timer = window.setTimeout(
      () => setDebouncedSearch(search.trim()),
      350,
    );
    return () => window.clearTimeout(timer);
  }, [search]);

  const reload = useCallback(() => {
    setLoading(true);
    setLoadError(null);
    Promise.all([
      listAdminRoles({
        search: debouncedSearch || undefined,
        sortBy,
        sortOrder,
      }),
      listAdminPrivileges(),
    ])
      .then(([roleResult, privilegeResult]) => {
        setRoles(roleResult.items.map(mapAdminRole));
        setAllPermissions(privilegeResult.items.map(mapAdminPrivilege));
      })
      .catch(() =>
        setLoadError("Không thể tải dữ liệu vai trò. Vui lòng thử lại."),
      )
      .finally(() => setLoading(false));
  }, [debouncedSearch, sortBy, sortOrder]);

  useEffect(() => {
    reload();
  }, [reload]);

  return {
    roles,
    setRoles,
    allPermissions,
    loading,
    loadError,
    reload,
  };
}
