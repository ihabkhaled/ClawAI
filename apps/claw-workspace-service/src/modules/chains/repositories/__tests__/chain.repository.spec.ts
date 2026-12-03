import { describe, expect, it, vi } from 'vitest';

import { ChainRepository } from '../chain.repository';

function makeRepo(count: number): { repo: ChainRepository; updateMany: ReturnType<typeof vi.fn> } {
  const updateMany = vi.fn().mockResolvedValue({ count });
  const repo = new ChainRepository({ workspaceChainRun: { updateMany } } as never);
  return { repo, updateMany };
}

describe('ChainRepository run bookkeeping', () => {
  it('judges an orphan by its last heartbeat, never by when the run started', async () => {
    const { repo, updateMany } = makeRepo(1);
    const silentSince = new Date('2026-12-03T10:00:00Z');

    await repo.markOrphanedRunsAsFailed(silentSince, 'gone');

    expect(updateMany.mock.calls[0]?.[0]?.where).toEqual({
      status: 'RUNNING',
      updatedAt: { lt: silentSince },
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
