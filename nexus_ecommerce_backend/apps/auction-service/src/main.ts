import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AuctionServiceModule } from './auction-service.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AuctionServiceModule);

  const config = new DocumentBuilder()
    .setTitle('Auction Service')
    .setDescription('Auction service API documentation')
    .setVersion('1.0')
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api/docs', app, document);

  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
