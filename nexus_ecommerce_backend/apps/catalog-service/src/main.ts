import { ValidationPipe, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { join } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app.module.js';
import { ApiExceptionFilter } from './common/api-exception.filter.js';
import { ApiResponseInterceptor } from './common/api-response.interceptor.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService);
  const logger = new Logger('CatalogService');

  app.setGlobalPrefix('api/v1', {
    exclude: ['internal/{*path}'],
  });
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  if (config.get<string>('SUPABASE_URL')) {
    app.useStaticAssets(
      join(
        config.get<string>('CATALOG_IMAGE_STORAGE_DIR') ||
          './storage/product-images',
      ),
      { prefix: '/product-images/' },
    );
  }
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
    .setTitle('Project Nexus - Catalog Service')
    .setDescription(
      'Product catalog, categories, SKU variants and product reviews APIs.',
    )
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('docs', app, document);

  const port = Number(config.get('CATALOG_PORT') || config.get('PORT') || 3102);
  await app.listen(port);
  logger.log(`Catalog Service: http://localhost:${port}/api/v1`);
  logger.log(`Catalog Swagger: http://localhost:${port}/docs`);
}

bootstrap();
