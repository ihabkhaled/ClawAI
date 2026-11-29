import { vi } from 'vitest';

import { FetchJobRepository } from '../fetch-job.repository';

describe('FetchJobRepository.listByUser', () => {
  it('lists jobs without the fetched page text', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const repository = new FetchJobRepository({ fetchJob: { findMany } } as never);

    await repository.listByUser('user-1', 100);

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'user-1' }, omit: { content: true } }),
    );
  });
});
