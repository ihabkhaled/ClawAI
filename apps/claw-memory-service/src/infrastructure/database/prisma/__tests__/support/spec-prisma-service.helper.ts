import { vi } from 'vitest';

import { AppConfig, type AppConfigType } from '../../../../../app/config/app.config';
import { PrismaService } from '../../prisma.service';
import { specDatabaseUrl } from './spec-database.helper';

/** The service's REAL `PrismaService` (narrowed models and all) on the spec database. */
export async function openSpecPrismaService(): Promise<PrismaService> {
  vi.spyOn(AppConfig, 'get').mockReturnValue({
    MEMORY_DATABASE_URL: specDatabaseUrl ?? '',
  } as AppConfigType);
  const prisma = new PrismaService();
  await prisma.onModuleInit();
  return prisma;
}
