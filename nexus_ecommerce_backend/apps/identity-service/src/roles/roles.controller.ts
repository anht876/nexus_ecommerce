import {
  Body,
  Controller,
  Delete,
  Get,
  Ip,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../common/jwt-auth.guard';
import type { AuthenticatedRequest } from '../common/jwt-auth.guard';
import { PrivilegeGuard } from '../common/privilege.guard';
import { RequirePrivileges } from '../common/require-privilege.decorator';
import { RolesService } from './roles.service';
import { CreateRoleDto, UpdateRoleDto } from './dto/role.dto';

@ApiTags('Admin - Roles')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PrivilegeGuard)
@Controller('admin/roles')
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @Get()
  @RequirePrivileges('ROLE.LIST')
  @ApiOperation({
    summary:
      'List roles with privileges, search, filter and sorting by role name by default',
  })
  list(
    @Query('search') search?: string,
    @Query('sortBy') sortBy?: string,
    @Query('sortOrder') sortOrder?: 'ASC' | 'DESC',
  ) {
    return this.roles.list(search, sortBy, sortOrder);
  }

  @Get(':id')
  @RequirePrivileges('ROLE.VIEW')
  @ApiOperation({ summary: 'Get role details and privilege codes' })
  get(@Param('id') id: string) {
    return this.roles.getById(id);
  }

  @Post()
  @RequirePrivileges('ROLE.CREATE')
  @ApiOperation({
    summary: 'Create a role; omitted privileges uses READ_ONLY defaults',
  })
  create(
    @Body() dto: CreateRoleDto,
    @Req() req: AuthenticatedRequest,
    @Ip() ip: string,
  ) {
    return this.roles.create(dto, req.user.id, ip);
  }

  @Patch(':id')
  @RequirePrivileges('ROLE.UPDATE')
  @ApiOperation({
    summary: 'Update a role name, description and privilege set',
  })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateRoleDto,
    @Req() req: AuthenticatedRequest,
    @Ip() ip: string,
  ) {
    return this.roles.update(id, dto, req.user.id, ip);
  }

  @Delete(':id')
  @RequirePrivileges('ROLE.DELETE')
  @ApiOperation({
    summary: 'Delete a role that is not system-protected or assigned to users',
  })
  remove(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
    @Ip() ip: string,
  ) {
    return this.roles.remove(id, req.user.id, ip);
  }
}

@ApiTags('Admin - Privileges')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PrivilegeGuard)
@Controller('admin/privileges')
export class AdminPrivilegesController {
  constructor(private readonly roles: RolesService) {}

  @Get()
  @RequirePrivileges('ROLE.VIEW')
  @ApiOperation({
    summary: 'List all privilege codes available for assignment to roles',
  })
  list() {
    return this.roles.listPrivileges();
  }
}
