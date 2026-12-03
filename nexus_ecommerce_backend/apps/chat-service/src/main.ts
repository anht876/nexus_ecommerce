import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { ApiExceptionFilter } from './common/api-exception.filter.js';
import { ApiResponseInterceptor } from './common/api-response.interceptor.js';
import { ChatServiceModule } from './chat-service.module.js';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(ChatServiceModule);
  const config = app.get(ConfigService);
  app.enableShutdownHooks();
  app.setGlobalPrefix('api/v1');
  app.use(helmet());
  app.enableCors({
    origin: (
      config.get<string>('CORS_ORIGIN') ||
      'http://localhost:5173,http://localhost:3000'
    )
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    credentials: true,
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
    .setTitle('Project Nexus - Chat Service')
    .setDescription(
      'Buyer-seller chat with text/emoji, private file attachments, online presence, Catalog product cards, read receipts and participant-count-gated WebRTC audio-call signaling via Gateway realtime.',
    )
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, document);

  const port = Number(
    config.get<string>('CHAT_PORT') || config.get<string>('PORT') || 3108,
  );
  await app.listen(port);
  console.log(`Chat Service: http://localhost:${port}/api/v1`);
  console.log(`Chat Swagger: http://localhost:${port}/api/docs`);
}

void bootstrap();
