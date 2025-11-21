import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { AppModule } from './app.module';

async function bootstrap() {
  const logger = new Logger('Worker');
  
  // Create NestJS application without HTTP server
  const app = await NestFactory.createApplicationContext(AppModule);

  logger.log('Worker process started and waiting for jobs...');

  // Keep the process alive
  process.on('SIGINT', async () => {
    logger.log('Received SIGINT, shutting down worker...');
    await app.close();
    process.exit(0);
  });

  process.on('SIGTERM', async () => {
    logger.log('Received SIGTERM, shutting down worker...');
    await app.close();
    process.exit(0);
  });
}

bootstrap().catch((error) => {
  console.error('Failed to start worker:', error);
  process.exit(1);
});


