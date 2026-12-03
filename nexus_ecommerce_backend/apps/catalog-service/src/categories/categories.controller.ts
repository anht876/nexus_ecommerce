import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
  ParseUUIDPipe,
  BadRequestException,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  isUUID, // đã có IsUUID, thêm isUUID function
} from 'class-validator';
import { Type } from 'class-transformer';
import { JwtAuthGuard } from '../common/jwt-auth.guard.js';
import { PrivilegeGuard } from '../common/privilege.guard.js';
import { RequirePrivileges } from '../common/require-privilege.decorator.js';
import {
  CategoriesService,
  CreateCategoryInput,
  UpdateCategoryInput,
} from './categories.service.js';

// ─── Privilege codes ──────────────────────────────────────────────────────────
// These must match the privilege codes seeded in Identity's role_privileges table.
const PRIV = {
  CREATE: 'CATEGORY.CREATE',
  UPDATE: 'CATEGORY.UPDATE',
  DELETE: 'CATEGORY.DELETE',
} as const;

// ─── DTOs ─────────────────────────────────────────────────────────────────────

export class CreateCategoryDto implements CreateCategoryInput {
  @ApiProperty({ example: 'Smartphones', maxLength: 200 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name!: string;

  @ApiPropertyOptional({
    example: 'smartphones',
    description:
      'URL slug — auto-generated from name if omitted. ' +
      'Must be lowercase, alphanumeric and hyphens only.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(220)
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    message:
      'slug must be lowercase, alphanumeric with hyphens (e.g. my-category)',
  })
  slug?: string;

  @ApiPropertyOptional({ maxLength: 2000 })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiPropertyOptional({
    description:
      'UUID of the parent category. Maximum depth is 3 levels. ' +
      'Omit to create a root category.',
  })
  @IsOptional()
  @IsUUID()
  parentId?: string;

  @ApiPropertyOptional({
    default: 0,
    description: 'Display sort order (lower = first)',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Type(() => Number)
  sortOrder?: number;
}

export class UpdateCategoryDto implements UpdateCategoryInput {
  @ApiPropertyOptional({ maxLength: 200 })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(220)
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    message: 'slug must be lowercase, alphanumeric with hyphens',
  })
  slug?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiPropertyOptional({
    nullable: true,
    description: 'New parent UUID. Pass null to promote to root.',
  })
  @IsOptional()
  @IsUUID()
  parentId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Type(() => Number)
  sortOrder?: number;
}

export class ListCategoriesQueryDto {
  @ApiPropertyOptional({
    description:
      'Filter by parent category UUID, or "root" to list only top-level categories.',
  })
  @IsOptional()
  @IsString()
  parentId?: string;

  @ApiPropertyOptional({ description: 'Search term against name and slug' })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({
    enum: ['name', 'sort_order', 'created_at'],
    default: 'sort_order',
  })
  @IsOptional()
  @IsEnum(['name', 'sort_order', 'created_at'])
  sortBy?: 'name' | 'sort_order' | 'created_at';

  @ApiPropertyOptional({ enum: ['ASC', 'DESC'], default: 'ASC' })
  @IsOptional()
  @IsEnum(['ASC', 'DESC'])
  sortDir?: 'ASC' | 'DESC';

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Type(() => Number)
  page?: number;

  @ApiPropertyOptional({ default: 50, minimum: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Type(() => Number)
  limit?: number;
}

// ─── Controller ──────────────────────────────────────────────────────────────

@ApiTags('Categories')
@Controller('categories')
export class CategoriesController {
  constructor(private readonly svc: CategoriesService) {}

  // ── Public endpoints (no auth required) ──────────────────────────────────

  @Get()
  @ApiOperation({
    summary: 'List categories with filter, sort and pagination (public)',
    description:
      'Returns only non-deleted categories. Supports filtering by parent, ' +
      'full-text search against name/slug, and pagination.',
  })
  @ApiQuery({ name: 'parentId', required: false })
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({
    name: 'sortBy',
    required: false,
    enum: ['name', 'sort_order', 'created_at'],
  })
  @ApiQuery({ name: 'sortDir', required: false, enum: ['ASC', 'DESC'] })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'limit', required: false })
  async list(@Query() query: ListCategoriesQueryDto) {
    if (
      query.parentId &&
      query.parentId !== 'root' &&
      !isUUID(query.parentId)
    ) {
      throw new BadRequestException({
        code: 'PARENT_ID_INVALID',
        message: 'parentId must be a valid UUID v4 or the literal "root".',
      });
    }
    return this.svc.list({
      parentId: query.parentId,
      search: query.search,
      sortBy: query.sortBy,
      sortDir: query.sortDir,
      page: query.page,
      limit: query.limit,
      activeOnly: true,
    });
  }

  @Get('stats')
  @ApiOperation({ summary: 'Get category statistics (public)' })
  async stats() {
    return this.svc.stats();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a single category by ID (public)' })
  async findOne(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.svc.findOne(id, true);
  }

  // ── Admin endpoints (require JWT + privilege) ─────────────────────────────

  @Post()
  @UseGuards(JwtAuthGuard, PrivilegeGuard)
  @RequirePrivileges(PRIV.CREATE)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Create a category (admin only — requires CATEGORY.CREATE)',
    description:
      '- Slug is auto-generated from name if not provided.\n' +
      '- Maximum category depth is 3.\n' +
      '- Duplicate slugs are rejected with 409.',
  })
  async create(@Body() dto: CreateCategoryDto) {
    return this.svc.create(dto);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, PrivilegeGuard)
  @RequirePrivileges(PRIV.UPDATE)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Update a category (admin only — requires CATEGORY.UPDATE)',
    description:
      '- Cycle detection is applied when changing parentId.\n' +
      '- Depth limit is enforced on reparenting.\n' +
      '- Descendant depths are updated automatically.',
  })
  async update(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateCategoryDto,
  ) {
    return this.svc.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(JwtAuthGuard, PrivilegeGuard)
  @RequirePrivileges(PRIV.DELETE)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Soft-delete a category (admin only — requires CATEGORY.DELETE)',
    description:
      '- Returns 409 if the category has active child categories.\n' +
      '- Returns 409 if the category has products assigned to it.',
  })
  async remove(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    await this.svc.remove(id);
  }
}
