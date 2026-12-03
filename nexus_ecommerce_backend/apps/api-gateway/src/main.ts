import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { json } from 'express';
import { AppModule } from './app.module.js';
import { GatewayExceptionFilter } from './gateway-exception.filter.js';
import { addGatewayProxyOperations } from './gateway-openapi.js';
import { GatewayRealtimeService } from './gateway-realtime.service.js';

async function bootstrap() {
  // The Gateway streams request bodies directly to upstreams; don't consume them with body-parser.
  const app = await NestFactory.create(AppModule, { bodyParser: false });
  const config = app.get(ConfigService);

  app.use(helmet());
  const allowedOrigins = (
    config.get<string>('CORS_ORIGIN') ||
    'http://localhost:5173,http://localhost:3000'
  )
    .split(',')
    .map((origin: string) => origin.trim())
    .filter(Boolean);
  // Gateway disables global body parsing to stream proxied uploads. Parse JSON only for this small internal event endpoint.
  app.use('/internal/v1/realtime/events', json({ limit: '64kb' }));
  app.enableCors({
    origin: allowedOrigins,
    credentials: true,
    allowedHeaders: [
      'Authorization',
      'Content-Type',
      'Accept',
      'X-Request-Id',
      'Idempotency-Key',
      'X-Guest-Cart-Token',
      'X-Trace-Id',
      'X-Payment-Signature',
      'X-Payment-Timestamp',
    ],
    exposedHeaders: ['X-Request-Id'],
  });
  app.useGlobalFilters(new GatewayExceptionFilter());

  const swaggerConfig = new DocumentBuilder()
    .setTitle('Project Nexus API Gateway')
    .setDescription(
      'Single public API entry point. Protected routes are authorized against the live Identity session and SRS privileges.',
    )
    .setVersion('1.0')
    // Use Nest Swagger's conventional `bearer` scheme name consistently across the
    // component declaration and every generated proxy operation.
    .addBearerAuth({
      type: 'http',
      scheme: 'bearer',
      bearerFormat: 'JWT',
      description:
        'Paste the accessToken value only. Swagger adds the Bearer prefix automatically.',
    })
    .build();
  const document = SwaggerModule.createDocument(app, swaggerConfig);
  addGatewayProxyOperations(document);
  SwaggerModule.setup('api/docs', app, document, {
    jsonDocumentUrl: 'api/docs-json',
    // Keep an authorization entered in Swagger when the UI is refreshed.
    swaggerOptions: {
      persistAuthorization: true,
      displayRequestDuration: true,
    },
  });

  const port = Number(config.get('GATEWAY_PORT') || config.get('PORT') || 3000);
  // Register the upgrade listener before the server begins accepting connections.
  app.get(GatewayRealtimeService).attach(app.getHttpServer(), allowedOrigins);
  await app.listen(port, config.get<string>('GATEWAY_HOST') || '0.0.0.0');
  // eslint-disable-next-line no-console
  console.log(`Nexus API Gateway: http://localhost:${port}/api/v1`);
  // eslint-disable-next-line no-console
  console.log(`Gateway Swagger: http://localhost:${port}/api/docs`);
}

await bootstrap();
