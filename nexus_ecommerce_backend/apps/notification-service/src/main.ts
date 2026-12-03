import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { ApiExceptionFilter } from './common/api-exception.filter.js';
import { ApiResponseInterceptor } from './common/api-response.interceptor.js';
import { NotificationServiceModule } from './notification-service.module.js';

async function bootstrap() {
  // rawBody: the SendGrid email webhook (NEB-75) verifies an ECDSA signature
  // over the exact request bytes, so the unparsed body must be available.
  const app = await NestFactory.create(NotificationServiceModule, {
    rawBody: true,
  });

  // Graceful shutdown: propagates SIGTERM/SIGINT to OnApplicationShutdown so
  // the RabbitMQ consumers stop deliveries and close their channels cleanly.
  app.enableShutdownHooks();

  // HTTP pipeline mirrors catalog-service/src/common (CLAUDE.md rule).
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

  const config = new DocumentBuilder()
    .setTitle('Notification Service')
    .setDescription(
      'Notification service API documentation. Event log endpoints are restricted to Admin and Support Staff.',
    )
    .setVersion('1.0')
    .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api/docs', app, document);

  const port = Number(
    process.env.NOTIFICATION_PORT || process.env.PORT || 3106,
  );
  await app.listen(port);
  // eslint-disable-next-line no-console
  console.log(`Notification Service: http://localhost:${port}`);
}
void bootstrap();
