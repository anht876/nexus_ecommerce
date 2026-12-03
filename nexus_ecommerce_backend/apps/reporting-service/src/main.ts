import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { ReportingServiceModule } from './reporting-service.module.js';

async function bootstrap() {
  const app = await NestFactory.create(ReportingServiceModule);

  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
    }),
  );

  const allowedOrigins = (
    process.env.CORS_ORIGIN || 'http://localhost:3001,http://localhost:3000'
  )
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.enableCors({
    origin: allowedOrigins,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key'],
  });

  const config = new DocumentBuilder()
    .setTitle('Nexus Reporting Service')
    .setDescription(
      'Reporting & Analytics service: KPI projections (GMV, orders, payments, refunds, users, products, auctions, deliveries) and freshness monitoring with eventual consistency SLAs.',
    )
    .setVersion('1.0')
    .addTag('KPI Projections & Freshness Monitoring')
    .addTag('Event Projection Consumer & Offsets')
    .addTag('Report Export Jobs')
    .addTag('Admin Reporting & Access Control')
    .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api/docs', app, document);

  const port = process.env.REPORTING_PORT ?? process.env.PORT ?? 3107;
  await app.listen(port);
  console.log(
    `Reporting service is running on http://localhost:${port}/api/docs`,
  );
}
await bootstrap();
