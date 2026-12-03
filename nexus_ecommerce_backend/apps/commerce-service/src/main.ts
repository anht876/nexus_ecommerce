import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { CommerceServiceModule } from './commerce-service.module.js';

async function bootstrap() {
  const app = await NestFactory.create(CommerceServiceModule, {
    rawBody: true,
  });
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));
  const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:3001')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  app.enableCors({
    origin: allowedOrigins,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Guest-Cart-Token',
      'Idempotency-Key',
      'X-Commerce-Payment-Secret',
    ],
  });

  const config = new DocumentBuilder()
    .setTitle('Commerce Service')
    .setDescription(
      'Commerce cart, checkout pricing, promotion campaign, and database health APIs.',
    )
    .setVersion('1.0')
    .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api/docs', app, document);

  await app.listen(process.env.COMMERCE_PORT ?? process.env.PORT ?? 3000);
}
await bootstrap();
