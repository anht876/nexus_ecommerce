import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import {
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsUUID } from 'class-validator';
import { SkusService } from './skus.service.js';

// ─── DTOs ─────────────────────────────────────────────────────────────────────

export class VerifySkusDto {
  @ApiProperty({
    description:
      'List of SKU IDs to verify (1–100). Duplicates are deduplicated; ' +
      'response order matches the deduplicated input.',
    type: [String],
    minItems: 1,
    maxItems: 100,
    example: ['33333333-0000-0000-0000-000000000001'],
  })
  @IsArray()
  @ArrayMinSize(1, { message: 'skuIds must contain at least 1 item.' })
  @ArrayMaxSize(100, { message: 'skuIds must contain at most 100 items.' })
  @IsUUID('4', { each: true, message: 'Each skuId must be a valid UUID v4.' })
  skuIds!: string[];
}

// ─── Controller ──────────────────────────────────────────────────────────────

/**
 * SKU Verification endpoint (public — no auth required).
 *
 * Used by Commerce during checkout (SRS §3.4.1.6 + §3.4.2.1) to
 * revalidate product availability and current price without violating
 * the cross-service DB isolation rule (SRS §4.1).
 */
@ApiTags('SKUs')
@Controller('skus')
export class SkusController {
  constructor(private readonly svc: SkusService) {}

  @Post('verify')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Batch-verify SKU sellability and current price (public)',
    description:
      '**No authentication required.**\n\n' +
      'Accepts 1–100 SKU IDs and returns per-SKU sellability status and ' +
      'current price. Always returns HTTP 200; per-item failures are ' +
      'encoded in the `sellable` / `reason` fields.\n\n' +
      '**Price is ONLY returned when `sellable = true`** to avoid leaking ' +
      'pricing for inactive/draft products.\n\n' +
      "**Inventory stock is NOT included** — that is Fulfillment's responsibility.\n\n" +
      'Duplicate input IDs are deduplicated; `summary.requested` reflects the ' +
      'unique count.',
  })
  async verify(@Body() dto: VerifySkusDto) {
    return this.svc.verify(dto.skuIds);
  }
}
