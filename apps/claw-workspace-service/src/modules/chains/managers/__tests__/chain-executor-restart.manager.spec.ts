import { describe, expect, it, type Mock, vi } from 'vitest';

import { CHAIN_STEP_INTERRUPTED_MESSAGE } from '../../constants/chain-cadence.constants';
import { ChainExecutorManager } from '../chain-executor.manager';

// A restart kills the process in the middle of a step. Nobody knows whether that step's write reached the
// provider, so it must never be sent again; steps that never started are safe to run.

const dsl = {
  steps: [
    { id: 'first', connectorId: 'c1', actionType: 'CREATE_TICKET', payload: {} },
    { id: 'second', connectorId: 'c1', actionType: 'SEND_SLACK', payload: {} },
  ],
};

const done = { stepId: 'first', status: 'SUCCEEDED', output: { externalId: 'A' }, error: null };

function makeHarness(steps: unknown[]): {
  manager: ChainExecutorManager;
  repo: Record<string, Mock>;
  write: Mock;
  can: Mock;
} {
  const write = vi.fn().mockResolvedValue({ success: true, externalId: 'x' });
  const can = vi.fn().mockResolvedValue(true);
  const repo: Record<string, Mock> = {
    findById: vi.fn().mockResolvedValue({ id: 'chain-1', userId: 'u1', isEnabled: true, dsl }),
    createRun: vi.fn().mockResolvedValue({ id: 'run-1' }),
    updateRun: vi.fn().mockResolvedValue({}),
    touchRunningRun: vi.fn().mockResolvedValue(undefined),
    claimFailedRunForResume: vi.fn().mockResolvedValue(true),
    createStep: vi.fn().mockResolvedValue({ id: 'row' }),
    updateStep: vi.fn().mockResolvedValue({}),
    findRunWithSteps: vi.fn().mockResolvedValue({
      id: 'run-1',
      chainId: 'chain-1',
      userId: 'u1',
      status: 'FAILED',
      error: null,
      wasResumed: false,
      startedAt: new Date(),
      finishedAt: new Date(),
      dslSnapshot: dsl,
      steps,
    }),
  };
  const manager = new ChainExecutorManager(
    repo as never,
    {
      findById: vi.fn().mockResolvedValue({ id: 'c1', provider: 'SLACK', encryptedTokens: 'enc' }),
    } as never,
    { getAdapter: vi.fn().mockReturnValue({ executeWriteAction: write }) } as never,
    { getValidAccessToken: vi.fn().mockResolvedValue('tok') } as never,
    { can } as never,
  );
  return { manager, repo, write, can };
}

describe('ChainExecutorManager after a restart', () => {
  it.each([
    ['still marked RUNNING', { stepId: 'second', status: 'RUNNING', output: null, error: null }],
    [
      'closed by the orphan sweep',
      { stepId: 'second', status: 'FAILED', output: null, error: CHAIN_STEP_INTERRUPTED_MESSAGE },
    ],
  ])('never repeats the step that was in flight (%s)', async (_label, inFlight) => {
    const { manager, repo, write } = makeHarness([done, inFlight]);

    await expect(manager.resume('u1', 'chain-1', 'run-1')).rejects.toMatchObject({
      code: 'RUN_NOT_RESUMABLE',
    });

    expect(write).not.toHaveBeenCalled();
    expect(repo['claimFailedRunForResume']).not.toHaveBeenCalled();
  });

  it('resumes a run interrupted between two steps and runs only the one that never started', async () => {
    const { manager, write } = makeHarness([done]);

    await manager.resume('u1', 'chain-1', 'run-1');

    expect(write).toHaveBeenCalledTimes(1);
    expect(write.mock.calls[0]?.[1]).toBe('SEND_SLACK');
  });

  it('does not call a write FAILED (and so repeatable) when only recording its success failed', async () => {
    const { manager, repo, write } = makeHarness([]);
    repo['updateStep']?.mockRejectedValueOnce(new Error('database is shutting down'));

    await manager.run('u1', 'chain-1');

    expect(write).toHaveBeenCalledTimes(1);
    expect(repo['updateStep']).not.toHaveBeenCalledWith(
      'row',
      expect.objectContaining({ status: 'FAILED' }),
    );
    expect(repo['updateRun']).toHaveBeenLastCalledWith(
      'run-1',
      expect.objectContaining({ status: 'FAILED' }),
    );
  });

  it('keeps a step resumable when it broke before anything was sent', async () => {
    const { manager, repo, write, can } = makeHarness([]);
    can.mockRejectedValue(new Error('db host 10.0.0.5 refused'));

    await manager.run('u1', 'chain-1');

    expect(write).not.toHaveBeenCalled();
    expect(repo['updateStep']).toHaveBeenCalledWith(
      'row',
      expect.objectContaining({ status: 'FAILED', error: 'chain run stopped unexpectedly' }),
    );
  });
});
