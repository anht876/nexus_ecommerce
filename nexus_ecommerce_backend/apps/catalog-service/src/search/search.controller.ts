import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { DiscoveryProductsQueryDto } from './dto/discovery-products-query.dto.js';
import { SearchProductsQueryDto } from './dto/search-products-query.dto.js';
import { SearchService } from './search.service.js';

/**
 * NEX-CAT-05 — public read endpoints. No auth guard is applied on purpose:
 * the ticket requires a public search/discovery surface that only exposes
 * ACTIVE products and never queries another service's DB.
 *
 * The Gateway adds the matching `anonymous: true` policies in gateway-routes.ts.
 */

@ApiTags('Search')
@Controller('search')
export class SearchController {
  constructor(private readonly search: SearchService) {}

  @Get('products')
  @ApiOperation({
    summary: 'Search ACTIVE products (public)',
    description:
      'Case-insensitive search over product name and brand, with category/price/seller/brand filters, ' +
      'allow-listed sorting, and pagination. Always returns only ACTIVE products; ' +
      'passing any non-ACTIVE status returns 400 SEARCH_STATUS_NOT_PUBLIC.',
  })
  @ApiResponse({ status: 200, description: 'Paginated product search result.' })
  @ApiResponse({
    status: 400,
    description: 'Invalid price range or non-public status.',
  })
  searchProducts(@Query() query: SearchProductsQueryDto) {
    return this.search.searchProducts(query);
  }
}

@ApiTags('Discovery')
@Controller('discovery')
export class DiscoveryController {
  constructor(private readonly search: SearchService) {}

  @Get('products')
  @ApiOperation({
    summary: 'Browse products by popularity or auction timing (public)',
    description:
      'Reads only from the catalog product projection. POPULAR / TRENDING use popularity_score; ' +
      'AUCTION_ENDING_SOON returns only items with a future auction_ends_at ordered by soonest end. ' +
      'No cross-service DB access.',
  })
  @ApiResponse({ status: 200, description: 'Discovery listing.' })
  discoveryProducts(@Query() query: DiscoveryProductsQueryDto) {
    return this.search.discoveryProducts(query);
  }
}
