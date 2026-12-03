import { Controller, Get } from '@nestjs/common';
import { CommerceServiceService } from './commerce-service.service.js';

@Controller()
export class CommerceServiceController {
  constructor(
    private readonly commerceServiceService: CommerceServiceService,
  ) {}

  @Get()
  getHello(): string {
    return this.commerceServiceService.getHello();
  }
}
