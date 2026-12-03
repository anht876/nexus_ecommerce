import { Module } from '@nestjs/common';
import {
  AdminReputationController,
  PublicReputationController,
  TransactionRatingController,
} from './reputation.controller.js';
import { ReputationService } from './reputation.service.js';

@Module({
  controllers: [
    PublicReputationController,
    TransactionRatingController,
    AdminReputationController,
  ],
  providers: [ReputationService],
  exports: [ReputationService],
})
export class ReputationModule {}
