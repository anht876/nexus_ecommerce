import { Module } from '@nestjs/common';
import {
  AdminPrivilegesController,
  RolesController,
} from './roles.controller.js';
import { RolesService } from './roles.service.js';

@Module({
  controllers: [RolesController, AdminPrivilegesController],
  providers: [RolesService],
  exports: [RolesService],
})
export class RolesModule {}
