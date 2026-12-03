import { SetMetadata } from '@nestjs/common';

export const REQUIRED_PRIVILEGES = 'required_privileges';
export const RequirePrivileges = (...privileges: string[]) =>
  SetMetadata(REQUIRED_PRIVILEGES, privileges);
