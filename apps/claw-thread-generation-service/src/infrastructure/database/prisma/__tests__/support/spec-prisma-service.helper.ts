import { vi } from 'vitest';

import { AppConfig } from '../../../../../app/config/app.config';
import { PrismaService } from '../../prisma.service';
import { specDatabaseUrl } from './spec-database.helper';

/** The real `PrismaService`, connected to the spec database. */
export async function openSpecPrismaService(): Promise<PrismaService> {
  const spy = vi.spyOn(AppConfig, 'get').mockReturnValue({
    THREAD_GENERATION_DATABASE_URL: specDatabaseUrl ?? '',
  } as ReturnType<typeof AppConfig.get>);
  const prisma = new PrismaService();
  spy.mockRestore();
  await prisma.onModuleInit();
  return prisma;
}
