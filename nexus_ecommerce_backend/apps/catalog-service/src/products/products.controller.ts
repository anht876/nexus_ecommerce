import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  UploadedFile,
  UseInterceptors,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Request,
  UseGuards,
  ParseUUIDPipe,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiBody,
  ApiProperty,
  ApiPropertyOptional,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  JwtAuthGuard,
  type AuthenticatedRequest,
} from '../common/jwt-auth.guard.js';
import { PrivilegeGuard } from '../common/privilege.guard.js';
import { RequirePrivileges } from '../common/require-privilege.decorator.js';
import { ProductsService, type CallerContext } from './products.service.js';
import { ProductImageUploadService } from './product-image-upload.service.js';
import { CatalogConfigService } from '../common/catalog-config.service.js';
import { FileInterceptor } from '@nestjs/platform-express';

// ─── Privilege codes (SRS §2.7) ────────────────────────────────────────────

const PRIV = {
  CREATE: 'PRODUCT.CREATE',
  UPDATE: 'PRODUCT.UPDATE',
  DELETE: 'PRODUCT.DELETE',
  LIST: 'PRODUCT.LIST',
  ADMIN: 'PRODUCT.ADMIN',
} as const;

// ─── Enums ─────────────────────────────────────────────────────────────────

enum ProductStatus {
  DRAFT = 'DRAFT',
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
  ARCHIVED = 'ARCHIVED',
}

// ─── DTOs ──────────────────────────────────────────────────────────────────

class CreateSkuDto {
  @ApiProperty({ example: 'PHONE-XS-RED-128GB', maxLength: 120 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  skuCode!: string;

  @ApiPropertyOptional({ example: { color: 'Red', storage: '128GB' } })
  @IsOptional()
  attributes?: Record<string, unknown>;

  @ApiProperty({
    example: 15990000,
    description: 'Price in VND (finite, non-negative)',
  })
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  price!: number;

  @ApiPropertyOptional({ description: 'Original price before discount (VND)' })
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  compareAtPrice?: number;

  @ApiPropertyOptional({ maxLength: 50 })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  barcode?: string;

  @ApiPropertyOptional({ description: 'Weight in grams', minimum: 0 })
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  weightGrams?: number;

  @ApiPropertyOptional({
    description: 'Package length in millimeters',
    minimum: 0,
  })
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  lengthMm?: number;

  @ApiPropertyOptional({
    description: 'Package width in millimeters',
    minimum: 0,
  })
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  widthMm?: number;

  @ApiPropertyOptional({
    description: 'Package height in millimeters',
    minimum: 0,
  })
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  heightMm?: number;
}

class CreateProductDto {
  @ApiProperty({ example: 'iPhone 15 Pro Max', maxLength: 400 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(400)
  name!: string;

  @ApiPropertyOptional({ example: 'iphone-15-pro-max', maxLength: 440 })
  @IsOptional()
  @IsString()
  @MaxLength(440)
  slug?: string;

  @ApiPropertyOptional({ maxLength: 5000 })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;

  @ApiPropertyOptional({ maxLength: 5000 })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  descriptionHtml?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional({ example: 'Apple', maxLength: 200 })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  brand?: string;

  @ApiPropertyOptional({ type: [CreateSkuDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateSkuDto)
  skus?: CreateSkuDto[];
}

class UpdateSkuDto {
  @ApiPropertyOptional({ example: 'PHONE-XS-RED-128GB', maxLength: 120 })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  skuCode?: string;

  @ApiPropertyOptional({ example: { variant: 'Đỏ 128GB' } })
  @IsOptional()
  attributes?: Record<string, unknown>;

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  price?: number;

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  compareAtPrice?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  barcode?: string;

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  weightGrams?: number;

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  lengthMm?: number;

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  widthMm?: number;

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  heightMm?: number;
}

class UpdateProductDto {
  @ApiPropertyOptional({ maxLength: 400 })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(400)
  name?: string;

  @ApiPropertyOptional({ maxLength: 440 })
  @IsOptional()
  @IsString()
  @MaxLength(440)
  slug?: string;

  @ApiPropertyOptional({ maxLength: 5000 })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;

  @ApiPropertyOptional({ maxLength: 5000 })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  descriptionHtml?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  categoryId?: string | null;

  @ApiPropertyOptional({ maxLength: 200 })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  brand?: string;
}

class TransitionStatusDto {
  @ApiProperty({
    enum: ProductStatus,
    description:
      'Target status. Allowed transitions: DRAFT→ACTIVE/ARCHIVED, ACTIVE→INACTIVE/ARCHIVED, ' +
      'INACTIVE→ACTIVE/ARCHIVED. ARCHIVED is terminal.',
  })
  @IsEnum(ProductStatus)
  newStatus!: ProductStatus;

  @ApiPropertyOptional({
    description: 'Optional reason for the transition (recorded in audit log)',
    maxLength: 500,
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

class ListProductsQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() search?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() categoryId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() brand?: string;
  @ApiPropertyOptional({ enum: ProductStatus })
  @IsOptional()
  @IsEnum(ProductStatus)
  status?: ProductStatus;
  @ApiPropertyOptional({ minimum: 0, type: Number })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Type(() => Number)
  minPrice?: number;
  @ApiPropertyOptional({ minimum: 0, type: Number })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Type(() => Number)
  maxPrice?: number;
  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Type(() => Number)
  page?: number = 1;
  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Type(() => Number)
  limit?: number = 20;
}

/**
 * NEX-CAT-04 — DTO extensions.
 *
 * The DTO itself only enforces structural validation (string length, UUID
 * format, hex checksum shape). Business policy — MAX_PRODUCT_IMAGES, host
 * allowlist, MIME allowlist, size cap — is enforced in ProductsService using
 * catalog.catalog_configs, so policy can be tuned at runtime without code
 * changes.
 */
class AddProductImageDto {
  @ApiProperty({
    example: 'https://cdn.nexus.vn/products/img.jpg',
    maxLength: 1000,
    description:
      'Public image URL. Host must match PRODUCT_IMAGE_URL_HOST_ALLOWLIST unless ' +
      'PRODUCT_IMAGE_ALLOW_EXTERNAL_URL=true in catalog.catalog_configs.',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  url!: string;

  @ApiPropertyOptional({ maxLength: 400 })
  @IsOptional()
  @IsString()
  @MaxLength(400)
  altText?: string;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;

  @ApiPropertyOptional({
    maxLength: 500,
    example: 'products/2026/10/img-abc123.jpg',
    description:
      'Object-storage key (S3/GCS path). Required when the URL host is managed and ' +
      'PRODUCT_IMAGE_REQUIRE_STORAGE_KEY_FOR_MANAGED=true.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Matches(/^[A-Za-z0-9._\-\/]+$/, {
    message:
      'storageKey may only contain letters, digits, dot, dash, underscore and slash',
  })
  storageKey?: string;

  @ApiPropertyOptional({
    maxLength: 100,
    example: 'image/jpeg',
    description:
      'Must be in PRODUCT_IMAGE_ALLOWED_MIME_TYPES (default jpeg/png/webp/avif).',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  mimeType?: string;

  @ApiPropertyOptional({
    minimum: 0,
    example: 1048576,
    description: 'Must be ≤ PRODUCT_IMAGE_MAX_SIZE_BYTES (default 5 MiB).',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  sizeBytes?: number;

  @ApiPropertyOptional({
    maxLength: 64,
    description: 'Optional SHA-256 hex checksum for dedupe/integrity checks.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  @Matches(/^[a-f0-9]{64}$/i, {
    message: 'checksum must be a 64-char hex string',
  })
  checksum?: string;
}

class UpdateProductImageDto {
  @ApiPropertyOptional({ maxLength: 1000 })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  url?: string;

  @ApiPropertyOptional({ maxLength: 400 })
  @IsOptional()
  @IsString()
  @MaxLength(400)
  altText?: string;

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;
}

// ─── Helper: resolve CallerContext from JWT ───────────────────────────────

function resolveCallerContext(req: AuthenticatedRequest): CallerContext {
  return {
    userId: req.user.id,
    isAdmin: req.user.permissions.includes(PRIV.ADMIN),
  };
}

// ─── Controller ────────────────────────────────────────────────────────────

@ApiTags('Products')
@Controller('products')
export class ProductsController {
  constructor(
    private readonly svc: ProductsService,
    private readonly upload: ProductImageUploadService,
    private readonly config: CatalogConfigService,
  ) {}

  // ── Public read endpoints ────────────────────────────────────────────────

  @Get()
  @ApiOperation({
    summary: 'Search, filter, sort and paginate products (public)',
  })
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({ name: 'categoryId', required: false })
  @ApiQuery({ name: 'brand', required: false })
  @ApiQuery({ name: 'status', required: false, enum: ProductStatus })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  list(@Query() query: ListProductsQueryDto) {
    return this.svc.list({
      search: query.search,
      categoryId: query.categoryId,
      brand: query.brand,
      status: query.status,
      minPrice: query.minPrice,
      maxPrice: query.maxPrice,
      page: query.page,
      limit: query.limit,
    });
  }

  @Get('mine')
  @UseGuards(JwtAuthGuard, PrivilegeGuard)
  @RequirePrivileges(PRIV.LIST)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'List products owned by the authenticated Seller',
  })
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({ name: 'status', required: false, enum: ProductStatus })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  mine(
    @Query() query: ListProductsQueryDto,
    @Request() req: AuthenticatedRequest,
  ) {
    return this.svc.list({
      search: query.search,
      categoryId: query.categoryId,
      brand: query.brand,
      status: query.status,
      minPrice: query.minPrice,
      maxPrice: query.maxPrice,
      page: query.page,
      limit: query.limit,
      sellerId: req.user.id,
    });
  }

  @Get(':id')
  @ApiOperation({
    summary:
      'Get a product with its SKUs (including currency) and images (public). ' +
      'Each image includes storage_key / mime_type / size_bytes / checksum when present (NEX-CAT-04).',
  })
  findOne(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.svc.findOne(id);
  }

  // ── Authenticated write endpoints ───────────────────────────────────────

  @Post()
  @UseGuards(JwtAuthGuard, PrivilegeGuard)
  @RequirePrivileges(PRIV.CREATE)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Create a product with optional SKUs (requires PRODUCT.CREATE)',
    description:
      '**Products always start at DRAFT status** (AC1). ' +
      'Use `POST /products/:id/status` to publish.\n\n' +
      '**sellerId is taken from your JWT** — passing it in the body has no effect (AC2).\n\n' +
      'All SKU prices must be non-negative numbers. Currency is always VND (AC3).\n\n' +
      'SKUs may optionally carry `weightGrams`, `lengthMm`, `widthMm`, `heightMm` for shipping (AC3).',
  })
  create(@Body() dto: CreateProductDto, @Request() req: AuthenticatedRequest) {
    return this.svc.create(dto, resolveCallerContext(req));
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, PrivilegeGuard)
  @RequirePrivileges(PRIV.UPDATE)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Update product metadata (requires PRODUCT.UPDATE)',
    description:
      'Sellers can only update their own products. ' +
      'Admins with PRODUCT.ADMIN can update any product.\n\n' +
      '**Status changes are NOT accepted here** — use `POST /products/:id/status`.',
  })
  update(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateProductDto,
    @Request() req: AuthenticatedRequest,
  ) {
    return this.svc.update(id, dto, resolveCallerContext(req));
  }

  @Post(':id/status')
  @UseGuards(JwtAuthGuard, PrivilegeGuard)
  @RequirePrivileges(PRIV.UPDATE)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Transition product status (requires PRODUCT.UPDATE)',
    description:
      'Enforces the status allow-list (AC1):\n\n' +
      '- `DRAFT → ACTIVE | ARCHIVED`\n' +
      '- `ACTIVE → INACTIVE | ARCHIVED`\n' +
      '- `INACTIVE → ACTIVE | ARCHIVED`\n' +
      '- `ARCHIVED → (none — terminal)`\n\n' +
      'Every transition is recorded in `product_status_audit` and published as ' +
      '`catalog.product.status_changed` outbox event.\n\n' +
      '**ARCHIVED is blocked (409) if the product has any active order/auction ' +
      'reference in `catalog.product_active_references` (AC4).**',
  })
  transitionStatus(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: TransitionStatusDto,
    @Request() req: AuthenticatedRequest,
  ) {
    return this.svc.transitionStatus(id, dto, resolveCallerContext(req));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(JwtAuthGuard, PrivilegeGuard)
  @RequirePrivileges(PRIV.DELETE)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Soft-delete a product (requires PRODUCT.DELETE)',
    description:
      'Sellers can only delete their own products. ' +
      'Returns 409 if the product has active orders or auctions (AC4).',
  })
  remove(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Request() req: AuthenticatedRequest,
  ) {
    return this.svc.remove(id, resolveCallerContext(req));
  }

  // ── Images (NEX-CAT-04) ─────────────────────────────────────────────────

  @Post(':id/images/upload')
  @UseGuards(JwtAuthGuard, PrivilegeGuard)
  @RequirePrivileges(PRIV.UPDATE)
  @ApiBearerAuth()
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
      required: ['file'],
    },
  })
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }),
  )
  async uploadImage(
    @Param('id', new ParseUUIDPipe({ version: '4' })) productId: string,
    @UploadedFile()
    file: { buffer: Buffer; mimetype: string; size: number } | undefined,
    @Request() req: AuthenticatedRequest,
  ) {
    if (!file) {
      throw new BadRequestException({
        code: 'PRODUCT_IMAGE_FILE_REQUIRED',
        message: 'Image file is required.',
      });
    }
    const policy = await this.config.getImagePolicy();
    const stored = await this.upload.store(productId, file, policy);
    try {
      return await this.svc.addImage(
        productId,
        stored,
        resolveCallerContext(req),
      );
    } catch (error) {
      await this.upload.remove(stored.storageKey);
      throw error;
    }
  }

  @Post(':id/images')
  @UseGuards(JwtAuthGuard, PrivilegeGuard)
  @RequirePrivileges(PRIV.UPDATE)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Add a product image (requires PRODUCT.UPDATE)',
    description:
      '**NEX-CAT-04:**\n\n' +
      '- `MAX_PRODUCT_IMAGES` from `catalog.catalog_configs` is enforced (baseline 5).\n' +
      '- The URL host must appear in `PRODUCT_IMAGE_URL_HOST_ALLOWLIST` unless ' +
      '`PRODUCT_IMAGE_ALLOW_EXTERNAL_URL=true`.\n' +
      '- `mimeType` (optional) must be in `PRODUCT_IMAGE_ALLOWED_MIME_TYPES`.\n' +
      '- `sizeBytes` (optional) must be ≤ `PRODUCT_IMAGE_MAX_SIZE_BYTES`.\n' +
      '- Managed-CDN images MAY require `storageKey` when ' +
      '`PRODUCT_IMAGE_REQUIRE_STORAGE_KEY_FOR_MANAGED=true`.\n\n' +
      '**No binary payload is stored in the Catalog DB** — only the URL reference, ' +
      'storage_key and metadata. The actual bytes live in Object Storage.\n\n' +
      'Sellers can only mutate their own products; ARCHIVED products are read-only. ' +
      'Use `DELETE /products/:id/images/:imageId` to remove an image.',
  })
  addImage(
    @Param('id', new ParseUUIDPipe({ version: '4' })) productId: string,
    @Body() dto: AddProductImageDto,
    @Request() req: AuthenticatedRequest,
  ) {
    return this.svc.addImage(productId, dto, resolveCallerContext(req));
  }

  @Patch(':id/images/:imageId')
  @UseGuards(JwtAuthGuard, PrivilegeGuard)
  @RequirePrivileges(PRIV.UPDATE)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Update a product image (requires PRODUCT.UPDATE)',
  })
  updateImage(
    @Param('id', new ParseUUIDPipe({ version: '4' })) productId: string,
    @Param('imageId', new ParseUUIDPipe({ version: '4' })) imageId: string,
    @Body() dto: UpdateProductImageDto,
    @Request() req: AuthenticatedRequest,
  ) {
    return this.svc.updateImage(
      productId,
      imageId,
      dto,
      resolveCallerContext(req),
    );
  }

  @Delete(':id/images/:imageId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(JwtAuthGuard, PrivilegeGuard)
  @RequirePrivileges(PRIV.UPDATE)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Remove a product image (requires PRODUCT.UPDATE)',
    description:
      'Returns 404 `PRODUCT_IMAGE_NOT_FOUND` when the image does not belong to ' +
      'this product. Returns 409 `PRODUCT_ARCHIVED` for archived products.',
  })
  removeImage(
    @Param('id', new ParseUUIDPipe({ version: '4' })) productId: string,
    @Param('imageId', new ParseUUIDPipe({ version: '4' })) imageId: string,
    @Request() req: AuthenticatedRequest,
  ) {
    return this.svc.removeImage(productId, imageId, resolveCallerContext(req));
  }

  // ── SKUs ────────────────────────────────────────────────────────────────

  @Post(':id/skus')
  @UseGuards(JwtAuthGuard, PrivilegeGuard)
  @RequirePrivileges(PRIV.UPDATE)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Add a SKU variant to a product (requires PRODUCT.UPDATE)',
    description:
      'AC3: SKU code must be globally unique. ' +
      'Response includes `currency: "VND"`. ' +
      'Weight and dimensions are optional; when present they must be non-negative. ' +
      'No stock or inventory fields are returned — those belong to Fulfillment.',
  })
  addSku(
    @Param('id', new ParseUUIDPipe({ version: '4' })) productId: string,
    @Body() dto: CreateSkuDto,
    @Request() req: AuthenticatedRequest,
  ) {
    return this.svc.addSku(productId, dto, resolveCallerContext(req));
  }

  @Patch(':id/skus/:skuId')
  @UseGuards(JwtAuthGuard, PrivilegeGuard)
  @RequirePrivileges(PRIV.UPDATE)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Update a SKU variant (requires PRODUCT.UPDATE)',
  })
  updateSku(
    @Param('id', new ParseUUIDPipe({ version: '4' })) productId: string,
    @Param('skuId', new ParseUUIDPipe({ version: '4' })) skuId: string,
    @Body() dto: UpdateSkuDto,
    @Request() req: AuthenticatedRequest,
  ) {
    return this.svc.updateSku(productId, skuId, dto, resolveCallerContext(req));
  }

  @Delete(':id/skus/:skuId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(JwtAuthGuard, PrivilegeGuard)
  @RequirePrivileges(PRIV.UPDATE)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Soft-delete a SKU variant (requires PRODUCT.UPDATE)',
  })
  removeSku(
    @Param('id', new ParseUUIDPipe({ version: '4' })) productId: string,
    @Param('skuId', new ParseUUIDPipe({ version: '4' })) skuId: string,
    @Request() req: AuthenticatedRequest,
  ) {
    return this.svc.removeSku(productId, skuId, resolveCallerContext(req));
  }
}
