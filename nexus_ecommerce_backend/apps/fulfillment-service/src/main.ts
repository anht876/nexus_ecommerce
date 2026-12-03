import { ValidationPipe, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app.module.js';
import { ApiExceptionFilter } from './common/api-exception.filter.js';
import { ApiResponseInterceptor } from './common/api-response.interceptor.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService);
  const logger = new Logger('FulfillmentService');

  app.setGlobalPrefix('api/v1', {
    // NEX-FUL-03: mọi path /internal/* bỏ qua global prefix /api/v1
    exclude: ['internal/{*path}'],
  });
  app.use(helmet());
  app.enableCors({
    origin: (
      config.get<string>('CORS_ORIGIN') ||
      'http://localhost:5173,http://localhost:3000,http://localhost:3001'
    ).split(','),
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
  app.useGlobalInterceptors(new ApiResponseInterceptor());
  app.useGlobalFilters(new ApiExceptionFilter());

  const swaggerConfig = new DocumentBuilder()
    .setTitle('Project Nexus — Fulfillment Service')
    .setDescription(
      'Inventory reservation, warehouse, shipping and carrier orchestration APIs. ' +
        'Internal endpoints under /internal/* are reserved for service-to-service calls.',
    )
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('docs', app, document);

  const port = Number(
    config.get('FULFILLMENT_PORT') || config.get('PORT') || 3105,
  );
  await app.listen(port);
  logger.log(`Fulfillment Service: http://localhost:${port}/api/v1`);
  logger.log(`Fulfillment Swagger: http://localhost:${port}/docs`);
}

bootstrap();
