import { Test, TestingModule } from '@nestjs/testing';
import { ReportingServiceController } from './reporting-service.controller.js';
import { ReportingServiceService } from './reporting-service.service.js';

describe('ReportingServiceController', () => {
  let reportingServiceController: ReportingServiceController;

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [ReportingServiceController],
      providers: [ReportingServiceService],
    }).compile();

    reportingServiceController = app.get<ReportingServiceController>(
      ReportingServiceController,
    );
  });

  describe('root', () => {
    it('should return "Hello World!"', () => {
      expect(reportingServiceController.getHello()).toBe('Hello World!');
    });
  });
});
