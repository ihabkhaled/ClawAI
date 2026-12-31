import { vi } from 'vitest';

import { AppConfig, type AppConfigType } from '../../../../../app/config/app.config';
import { PrismaService } from '../../prisma.service';
import { specDatabaseUrl } from './spec-database.helper';

/** The service's REAL `PrismaService` on the spec database. */
export async function openSpecPrismaService(): Promise<PrismaService> {
  const spy = vi
    .spyOn(AppConfig, 'get')
    .mockReturnValue({ FILES_DATABASE_URL: specDatabaseUrl ?? '' } as AppConfigType);
  const prisma = new PrismaService();
  spy.mockRestore();
  await prisma.onModuleInit();
  return prisma;
}
