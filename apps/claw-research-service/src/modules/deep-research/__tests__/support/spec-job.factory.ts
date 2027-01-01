import {
  type ResearchJob,
  type ResearchJobCreateInput,
  ResearchJobStatus,
} from '../../../../generated/prisma';
import type { PrismaDatabase } from '../../../../generated/prisma/client';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { addJob } from '../deep-price-policy-pg-harness';

/** Never due, so no other spec file's worker claim can take a job made here. */
export const NEVER_DUE = new Date('2999-01-01T00:00:00.000Z');

/** One job (with its run and one source) on the shared spec database; ended unless the test says otherwise. */
export const seedJob = (
  prisma: PrismaService,
  over: Partial<ResearchJobCreateInput> = {},
): Promise<ResearchJob> =>
  addJob(prisma as unknown as PrismaDatabase, {
    status: ResearchJobStatus.COMPLETED,
    nextRunAt: NEVER_DUE,
    expiresAt: NEVER_DUE,
    ...over,
  });
