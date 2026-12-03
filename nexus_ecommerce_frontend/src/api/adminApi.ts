import { identityRequest } from "./authApi";
import type {
  AdminPrivilegeList,
  AdminRole,
  AdminRoleInput,
  AdminRoleList,
  AdminRoleQuery,
  AdminRoleUpdateInput,
  AdminUser,
  AdminUserList,
  AdminUserQuery,
  CreateAdminUserInput,
  UpdateAdminUserInput,
} from "../types/adminType";

export function listAdminUsers(
  query: AdminUserQuery = {},
): Promise<AdminUserList> {
  return identityRequest<AdminUserList>({
    method: "GET",
    url: "/admin/users",
    params: query,
  });
}

export function getAdminUser(id: string): Promise<AdminUser> {
  return identityRequest<AdminUser>({
    method: "GET",
    url: `/admin/users/${id}`,
  });
}

export function createAdminUser(
  input: CreateAdminUserInput,
): Promise<AdminUser> {
  return identityRequest<AdminUser>({
    method: "POST",
    url: "/admin/users",
    data: input,
  });
}

export function updateAdminUser(
  id: string,
  input: UpdateAdminUserInput,
): Promise<AdminUser> {
  return identityRequest<AdminUser>({
    method: "PATCH",
    url: `/admin/users/${id}`,
    data: input,
  });
}

export function deleteAdminUser(id: string): Promise<void> {
  return identityRequest<void>({ method: "DELETE", url: `/admin/users/${id}` });
}

export function listAdminRoles(
  query: AdminRoleQuery = {},
): Promise<AdminRoleList> {
  return identityRequest<AdminRoleList>({
    method: "GET",
    url: "/admin/roles",
    params: query,
  });
}

export function createAdminRole(input: AdminRoleInput): Promise<AdminRole> {
  return identityRequest<AdminRole>({
    method: "POST",
    url: "/admin/roles",
    data: input,
  });
}

export function updateAdminRole(
  id: string,
  input: AdminRoleUpdateInput,
): Promise<AdminRole> {
  return identityRequest<AdminRole>({
    method: "PATCH",
    url: `/admin/roles/${id}`,
    data: input,
  });
}

export function deleteAdminRole(id: string): Promise<void> {
  return identityRequest<void>({ method: "DELETE", url: `/admin/roles/${id}` });
}

export function listAdminPrivileges(): Promise<AdminPrivilegeList> {
  return identityRequest<AdminPrivilegeList>({
    method: "GET",
    url: "/admin/privileges",
  });
}

export function changeAdminUserPassword(
  id: string,
  newPassword: string,
): Promise<void> {
  const payload = { newPassword };
  return identityRequest<void>({
    method: "PATCH",
    url: `/admin/users/${id}/password`,
    data: payload,
  });
}

export function assignAdminUserRoles(
  id: string,
  roleIds: string[],
): Promise<AdminUser> {
  const payload = { roleIds };
  return identityRequest<AdminUser>({
    method: "PUT",
    url: `/admin/users/${id}/roles`,
    data: payload,
  });
}
