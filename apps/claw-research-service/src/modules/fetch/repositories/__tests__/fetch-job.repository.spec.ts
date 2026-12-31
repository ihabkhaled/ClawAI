import { vi } from 'vitest';

import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import { FetchJobRepository } from '../fetch-job.repository';

describe('FetchJobRepository.listByUser', () => {
  it('lists jobs without the fetched page text', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const repository = new FetchJobRepository(prismaDouble({ fetchJob: { findMany } }));

    await repository.listByUser('user-1', 100);

    const [args] = findMany.mock.calls[0] as [{ where: unknown; select: object }];
    expect(args.where).toEqual({ userId: 'user-1' });
    expect(args.select).toHaveProperty('title');
    expect(args.select).not.toHaveProperty('content');
  });
});
