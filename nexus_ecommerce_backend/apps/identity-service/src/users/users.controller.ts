import {
  Body,
  Controller,
  Delete,
  Get,
  Ip,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../common/jwt-auth.guard.js';
import type { AuthenticatedRequest } from '../common/jwt-auth.guard.js';
import { PrivilegeGuard } from '../common/privilege.guard.js';
import { RequirePrivileges } from '../common/require-privilege.decorator.js';
import { UsersService } from './users.service.js';
import {
  AdminChangePasswordDto,
  AssignRolesDto,
  CreateUserDto,
  ListUsersQueryDto,
  UpdateProfileDto,
  UpdateUserDto,
} from './dto/user.dto.js';
import {
  CreateUserAddressDto,
  UpdateUserAddressDto,
} from './dto/address.dto.js';

@ApiTags('Profile')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class ProfileController {
  constructor(private readonly users: UsersService) {}

  @Get('me')
  @RequirePrivileges('PROFILE.VIEW')
  @UseGuards(PrivilegeGuard)
  @ApiOperation({ summary: 'View own profile' })
  getMe(@Req() req: AuthenticatedRequest) {
    return this.users.getById(req.user.id);
  }

  @Patch('me')
  @RequirePrivileges('PROFILE.UPDATE')
  @UseGuards(PrivilegeGuard)
  @ApiOperation({
    summary:
      'Update own profile; all SRS-required profile fields must be provided',
  })
  updateMe(
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpdateProfileDto,
    @Ip() ip: string,
  ) {
    return this.users.updateProfile(req.user.id, dto, req.user.id, ip, false);
  }

  @Get('me/addresses')
  @RequirePrivileges('PROFILE.VIEW')
  @UseGuards(PrivilegeGuard)
  @ApiOperation({
    summary: 'List address-book entries belonging to the authenticated user',
  })
  listMyAddresses(@Req() req: AuthenticatedRequest) {
    return this.users.listOwnAddresses(req.user.id);
  }

  @Post('me/addresses')
  @RequirePrivileges('PROFILE.UPDATE')
  @UseGuards(PrivilegeGuard)
  @ApiOperation({
    summary: 'Create an address-book entry for the authenticated user',
  })
  createMyAddress(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateUserAddressDto,
    @Ip() ip: string,
  ) {
    return this.users.createOwnAddress(req.user.id, dto, ip);
  }

  @Patch('me/addresses/:addressId')
  @RequirePrivileges('PROFILE.UPDATE')
  @UseGuards(PrivilegeGuard)
  @ApiOperation({
    summary: 'Update one address-book entry owned by the authenticated user',
  })
  updateMyAddress(
    @Req() req: AuthenticatedRequest,
    @Param('addressId', new ParseUUIDPipe({ version: '4' })) addressId: string,
    @Body() dto: UpdateUserAddressDto,
    @Ip() ip: string,
  ) {
    return this.users.updateOwnAddress(req.user.id, addressId, dto, ip);
  }

  @Delete('me/addresses/:addressId')
  @RequirePrivileges('PROFILE.UPDATE')
  @UseGuards(PrivilegeGuard)
  @ApiOperation({
    summary:
      'Soft-delete one address-book entry owned by the authenticated user',
  })
  deleteMyAddress(
    @Req() req: AuthenticatedRequest,
    @Param('addressId', new ParseUUIDPipe({ version: '4' })) addressId: string,
    @Ip() ip: string,
  ) {
    return this.users.deleteOwnAddress(req.user.id, addressId, ip);
  }

  @Patch('me/password')
  @RequirePrivileges('PROFILE.CHANGE_PASSWORD')
  @UseGuards(PrivilegeGuard)
  @ApiOperation({ summary: 'Change own password' })
  changePassword(
    @Req() req: AuthenticatedRequest,
    @Body() dto: AdminChangePasswordDto,
    @Ip() ip: string,
  ) {
    return this.users.changeOwnPassword(
      req.user.id,
      req.user.sessionId,
      dto.newPassword,
      ip,
    );
  }
}

@ApiTags('Admin - Users')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PrivilegeGuard)
@Controller('admin/users')
export class AdminUsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @RequirePrivileges('USER.LIST')
  @ApiOperation({
    summary:
      'Search/filter/sort users with client-controlled pagination (limit 1–100, default 10); page defaults to 1 and search can be passed as search or query',
  })
  list(@Query() query: ListUsersQueryDto) {
    return this.users.list(query);
  }

  @Get(':id')
  @RequirePrivileges('USER.VIEW')
  @ApiOperation({ summary: 'View detailed user information' })
  get(@Param('id') id: string) {
    return this.users.getById(id);
  }

  @Post()
  @RequirePrivileges('USER.CREATE')
  @ApiOperation({ summary: 'Admin creates a user account' })
  create(
    @Body() dto: CreateUserDto,
    @Req() req: AuthenticatedRequest,
    @Ip() ip: string,
  ) {
    return this.users.createByAdmin(dto, req.user.id, ip);
  }

  @Patch(':id')
  @RequirePrivileges('USER.UPDATE')
  @ApiOperation({ summary: 'Update user information' })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateUserDto,
    @Req() req: AuthenticatedRequest,
    @Ip() ip: string,
  ) {
    return this.users.adminUpdate(id, dto, req.user.id, ip);
  }

  // Action-named alias: the final URL segment is `update`, which makes the
  // browser Network request list readable during development/demo reviews.
  // Keep PATCH /:id above for existing clients; both routes enforce the same privilege.
  @Patch(':id/update')
  @RequirePrivileges('USER.UPDATE')
  @ApiOperation({ summary: 'Update user information' })
  updateByAction(
    @Param('id') id: string,
    @Body() dto: UpdateUserDto,
    @Req() req: AuthenticatedRequest,
    @Ip() ip: string,
  ) {
    return this.users.adminUpdate(id, dto, req.user.id, ip);
  }

  @Delete(':id')
  @RequirePrivileges('USER.DELETE')
  @ApiOperation({ summary: 'Soft-delete or delete an eligible user account' })
  remove(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
    @Ip() ip: string,
  ) {
    return this.users.remove(id, req.user.id, ip);
  }

  @Patch(':id/password')
  @RequirePrivileges('USER.CHANGE_PASSWORD')
  @ApiOperation({ summary: 'Administrator changes a user password' })
  changePassword(
    @Param('id') id: string,
    @Body() dto: AdminChangePasswordDto,
    @Req() req: AuthenticatedRequest,
    @Ip() ip: string,
  ) {
    return this.users.adminChangePassword(id, dto.newPassword, req.user.id, ip);
  }

  @Put(':id/roles')
  @RequirePrivileges('USER.UPDATE')
  @ApiOperation({
    summary:
      'Replace role assignments; new SELLER grants require an approved seller-upgrade request and preserve BUYER',
  })
  assignRoles(
    @Param('id') id: string,
    @Body() dto: AssignRolesDto,
    @Req() req: AuthenticatedRequest,
    @Ip() ip: string,
  ) {
    return this.users.assignRoles(id, dto.roleIds, req.user.id, ip);
  }
}
