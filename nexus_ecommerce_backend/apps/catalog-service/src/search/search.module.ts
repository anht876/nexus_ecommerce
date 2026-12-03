import { Module } from '@nestjs/common';
import { DiscoveryController, SearchController } from './search.controller.js';
import { SearchService } from './search.service.js';

@Module({
  controllers: [SearchController, DiscoveryController],
  providers: [SearchService],
  exports: [SearchService],
})
export class SearchModule {}
