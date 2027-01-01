import { describe, expect, it, vi } from 'vitest';

import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import { ResearchJobRepository } from '../repositories/research-job.repository';

describe('ResearchJobRepository.findOwned', () => {
  it("asks only for the owner's jobs that are not removed", async () => {
    const findFirst = vi.fn().mockResolvedValue(null);
    const repository = new ResearchJobRepository(prismaDouble({ researchJob: { findFirst } }));
    await repository.findOwned('job-1', 'user-1');
    expect(findFirst).toHaveBeenCalledWith({
      where: {
        id: 'job-1',
        userId: 'user-1',
        deletedAt: null,
        OR: [{ stage: null }, { stage: { notIn: expect.any(Array) } }],
        // An expired report is not the owner's to open any more.
        AND: [{ OR: [{ reportExpiresAt: null }, { reportExpiresAt: { gt: expect.any(Date) } }] }],
      },
    });
  });
});
