export type AdminUser = {
  id: string;
  fullName: string;
  email: string;
  phone?: string;
  identityNumber?: string;
  gender?: string;
  address?: string;
  dateOfBirth?: string;
  status?: string;
  roles?: string[];
  lastLoginAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
};

export type AdminUserList = {
  items: AdminUser[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages?: number;
  };
  empty: boolean;
};

export type AdminUserQuery = {
  search?: string;
  status?: string;
  role?: string;
  gender?: string;
  page?: number;
  limit?: number;
  sortBy?: "fullName" | "email" | "phone" | "createdAt" | "status";
  sortOrder?: "ASC" | "DESC";
};

export type CreateAdminUserInput = {
  email: string;
  phone: string;
  fullName: string;
  identityNumber: string;
  gender: string;
  address: string;
  dateOfBirth: string;
  password: string;
};

export type UpdateAdminUserInput = Partial<
  Omit<CreateAdminUserInput, "password" | "phone" | "identityNumber">
> & {
  status?: "ACTIVE" | "INACTIVE" | "SUSPENDED";
};

export type AdminRole = {
  id: string;
  name: string;
  code: string;
  description: string;
  is_system: boolean;
  created_at: string;
  updated_at: string;
  privileges: string[];
};

export type AdminRoleQuery = {
  search?: string;
  sortBy?: "name" | "code" | "createdAt";
  sortOrder?: "ASC" | "DESC";
};

export type AdminRoleList = {
  items: AdminRole[];
  empty: boolean;
};

export type AdminRoleInput = {
  name: string;
  code?: string;
  description: string;
  privileges?: string[];
};

export type AdminRoleUpdateInput = {
  name: string;
  description: string;
  privileges: string[];
};

export type AdminPrivilege = {
  code: string;
  description: string;
  created_at: string;
};

export type AdminPrivilegeList = {
  items: AdminPrivilege[];
  total: number;
  empty: boolean;
};
