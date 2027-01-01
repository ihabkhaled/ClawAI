import { vi } from 'vitest';

import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import type { ResearchJobCondition } from '../types/deep-job-condition.types';

/** A reusable job filter as a plain object a spec can assert on. */
export async function whereOf(condition: ResearchJobCondition): Promise<Record<string, unknown>> {
  const findMany = vi.fn().mockResolvedValue([]);
  await prismaDouble({ researchJob: { findMany } }).orm.public.ResearchJob.where(condition).all();
  return (findMany.mock.calls[0]?.[0] as { where: Record<string, unknown> }).where;
}
