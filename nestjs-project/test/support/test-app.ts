import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerStorage, ThrottlerStorageService } from '@nestjs/throttler';
import type { App } from 'supertest/types';
import { AppModule } from '../../src/app.module';
import { DomainExceptionFilter } from '../../src/common/filters/domain-exception.filter';
import { ValidationExceptionFilter } from '../../src/common/filters/validation-exception.filter';
import { cleanVideos } from '../../src/test/videos';

export type TestApp = INestApplication<App>;

/** Aplicação real, com os mesmos pipes e filtros globais de `main.ts`. */
export async function createTestApp(): Promise<TestApp> {
  const module = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  const app = module.createNestApplication<TestApp>();
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(
    new DomainExceptionFilter(),
    new ValidationExceptionFilter(),
  );
  return app.init();
}

/** Apaga arquivos, registros e a contagem de requisições de testes anteriores. */
export async function resetTestApp(app: TestApp): Promise<void> {
  await cleanVideos(app);
  app.get<ThrottlerStorageService>(ThrottlerStorage).storage.clear();
}

export async function closeTestApp(app: TestApp): Promise<void> {
  await resetTestApp(app);
  await app.close();
}
