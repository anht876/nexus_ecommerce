import { Module } from '@nestjs/common';
import { ProfileController, AdminUsersController } from './users.controller.js';
import { UsersService } from './users.service.js';
import {
  MySellerUpgradeRequestsController,
  AdminSellerUpgradeRequestsController,
} from './seller-applications.controller.js';
import { SellerApplicationsService } from './seller-applications.service.js';

@Module({
  controllers: [
    ProfileController,
    AdminUsersController,
    MySellerUpgradeRequestsController,
    AdminSellerUpgradeRequestsController,
  ],
  providers: [UsersService, SellerApplicationsService],
  exports: [UsersService],
})
export class UsersModule {}
