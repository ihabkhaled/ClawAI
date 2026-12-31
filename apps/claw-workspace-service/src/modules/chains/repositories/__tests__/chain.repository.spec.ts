import { describe, expect, it, vi } from 'vitest';

import { CHAIN_STEP_INTERRUPTED_MESSAGE } from '../../constants/chain-cadence.constants';
import { ChainRepository } from '../chain.repository';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

function makeRepo(count: number): {
  repo: ChainRepository;
  updateMany: ReturnType<typeof vi.fn>;
  updateSteps: ReturnType<typeof vi.fn>;
} {
  const updateMany = vi.fn().mockResolvedValue({ count });
  const updateSteps = vi.fn().mockResolvedValue({ count });
  const repo = new ChainRepository(
    prismaDouble({
      workspaceChainRun: { updateMany },
      workspaceChainRunStep: { updateMany: updateSteps },
    }),
  );
  return { repo, updateMany, updateSteps };
}

describe('ChainRepository run bookkeeping', () => {
  it('judges an orphan by its last heartbeat, never by when the run started', async () => {
    const { repo, updateMany } = makeRepo(1);
    const silentSince = new Date('2026-12-03T10:00:00Z');

    await expect(repo.markOrphanedRunsAsFailed(silentSince, 'gone')).resolves.toBe(1);

    expect(updateMany.mock.calls[0]?.[0]?.where).toEqual({
      status: 'RUNNING',
      updatedAt: { lt: silentSince },
    });
  });

  it('closes the step an orphaned run was in as interrupted, not left RUNNING', async () => {
    const { repo, updateSteps } = makeRepo(1);
    const silentSince = new Date('2026-12-03T10:00:00Z');

    await repo.markOrphanedRunsAsFailed(silentSince, 'gone');

    expect(updateSteps.mock.calls[0]?.[0]).toMatchObject({
      where: { status: 'RUNNING', run: { status: 'RUNNING', updatedAt: { lt: silentSince } } },
      data: { status: 'FAILED', error: CHAIN_STEP_INTERRUPTED_MESSAGE, errorClass: 'PERMANENT' },
    });
  });

  it('heartbeats only a run that is still RUNNING', async () => {
    const { repo, updateMany } = makeRepo(1);

    await repo.touchRunningRun('run-1');

    expect(updateMany.mock.calls[0]?.[0]?.where).toEqual({ id: 'run-1', status: 'RUNNING' });
  });

  it('claims a resume only from FAILED, and says when it lost', async () => {
    const won = makeRepo(1);
    const lost = makeRepo(0);

    await expect(won.repo.claimFailedRunForResume('run-1')).resolves.toBe(true);
    await expect(lost.repo.claimFailedRunForResume('run-1')).resolves.toBe(false);
    expect(won.updateMany.mock.calls[0]?.[0]?.where).toEqual({ id: 'run-1', status: 'FAILED' });
  });
});
