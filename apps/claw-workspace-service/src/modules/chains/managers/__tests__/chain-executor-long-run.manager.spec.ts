import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import { BusinessException } from '../../../../common/errors/business.exception';
import {
  CHAIN_RUN_HEARTBEAT_MS,
  CHAIN_RUN_RESPONSE_WAIT_MS,
} from '../../constants/chain-cadence.constants';
import { ChainExecutorManager } from '../chain-executor.manager';

// A 20-step chain of slow provider writes outlives every timeout on the path (browser 30 s, nginx 150 s), so
// the request must answer with a RUNNING view while the run carries on and records its own result.

const STEP_MS = 30_000;

const longDsl = {
  steps: Array.from({ length: 20 }, (_, index) => ({
    id: `s${String(index)}`,
    connectorId: 'c1',
    actionType: 'SEND_SLACK',
    payload: {},
  })),
};

type Harness = {
  manager: ChainExecutorManager;
  repo: Record<string, Mock>;
  write: Mock;
  state: { status: string };
};

function slowWrite(): Promise<{ success: boolean; externalId: string }> {
  return new Promise((resolve) => {
    setTimeout(() => resolve({ success: true, externalId: 'x' }), STEP_MS);
  });
}

function makeHarness(overrides: { token?: Mock; claim?: boolean; run?: unknown } = {}): Harness {
  const state = { status: 'RUNNING' };
  const write = vi.fn().mockImplementation(slowWrite);
  const repo: Record<string, Mock> = {
    findById: vi
      .fn()
      .mockResolvedValue({ id: 'chain-1', userId: 'u1', isEnabled: true, dsl: longDsl }),
    createRun: vi.fn().mockResolvedValue({ id: 'run-1' }),
    updateRun: vi.fn().mockImplementation((_id: string, data: { status?: string }) => {
      state.status = data.status ?? state.status;
      return Promise.resolve({});
    }),
    touchRunningRun: vi.fn().mockResolvedValue(undefined),
    claimFailedRunForResume: vi.fn().mockResolvedValue(overrides.claim ?? true),
    createStep: vi.fn().mockResolvedValue({ id: 'row' }),
    updateStep: vi.fn().mockResolvedValue({}),
    findRunWithSteps: vi.fn().mockImplementation(() =>
      Promise.resolve(
        overrides.run ?? {
          id: 'run-1',
          chainId: 'chain-1',
          userId: 'u1',
          status: state.status,
          error: null,
          wasResumed: false,
          startedAt: new Date(),
          finishedAt: null,
          steps: [],
        },
      ),
    ),
  };
  const manager = new ChainExecutorManager(
    repo as never,
    {
      findById: vi.fn().mockResolvedValue({ id: 'c1', provider: 'SLACK', encryptedTokens: 'enc' }),
    } as never,
    { getAdapter: vi.fn().mockReturnValue({ executeWriteAction: write }) } as never,
    { getValidAccessToken: overrides.token ?? vi.fn().mockResolvedValue('tok') } as never,
    { can: vi.fn().mockResolvedValue(true) } as never,
  );
  return { manager, repo, write, state };
}

describe('ChainExecutorManager long runs', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('answers with a RUNNING view inside the response budget and finishes all 20 steps afterwards', async () => {
    const { manager, repo, write, state } = makeHarness();
    let answered: string | null = null;
    const request = manager.run('u1', 'chain-1').then((view) => {
      answered = view.status;
    });

    await vi.advanceTimersByTimeAsync(CHAIN_RUN_RESPONSE_WAIT_MS);
    expect(answered).toBe('RUNNING');
    await request;

    await vi.advanceTimersByTimeAsync(STEP_MS * longDsl.steps.length);
    expect(write).toHaveBeenCalledTimes(longDsl.steps.length);
    expect(state.status).toBe('COMPLETED');
    expect(repo['updateRun']).toHaveBeenLastCalledWith(
      'run-1',
      expect.objectContaining({ status: 'COMPLETED' }),
    );
  });

  it('keeps the response budget under the 30 s browser client timeout', () => {
    expect(CHAIN_RUN_RESPONSE_WAIT_MS).toBeLessThan(30_000);
  });

  it('heartbeats while it runs and stops once the run ends', async () => {
    const { manager, repo } = makeHarness();
    const request = manager.run('u1', 'chain-1');
    await vi.advanceTimersByTimeAsync(CHAIN_RUN_HEARTBEAT_MS);
    expect(repo['touchRunningRun']).toHaveBeenCalledWith('run-1');
    await vi.advanceTimersByTimeAsync(STEP_MS * longDsl.steps.length);
    await request;

    const beats = repo['touchRunningRun']?.mock.calls.length;
    await vi.advanceTimersByTimeAsync(CHAIN_RUN_HEARTBEAT_MS * 3);
    expect(repo['touchRunningRun']?.mock.calls.length).toBe(beats);
  });

  it('records a token refresh that throws as a failed step and a failed run, not a stuck RUNNING one', async () => {
    const { manager, repo, state } = makeHarness({
      token: vi.fn().mockRejectedValue(new Error('workspace.token_refresh_failed: HTTP 401')),
    });
    await manager.run('u1', 'chain-1');

    expect(repo['updateStep']).toHaveBeenCalledWith(
      'row',
      expect.objectContaining({ status: 'FAILED', errorClass: 'AUTH' }),
    );
    expect(state.status).toBe('FAILED');
  });

  it('marks the run FAILED when the bookkeeping itself throws, without leaking the cause', async () => {
    const { manager, repo } = makeHarness();
    repo['createStep']?.mockRejectedValue(new Error('db host 10.0.0.5 refused'));

    await manager.run('u1', 'chain-1');

    expect(repo['updateRun']).toHaveBeenLastCalledWith(
      'run-1',
      expect.objectContaining({
        status: 'FAILED',
        error: 'chain run stopped unexpectedly',
      }),
    );
  });

  it('refuses a second resume that lost the claim and writes nothing (double click)', async () => {
    const { manager, write } = makeHarness({
      claim: false,
      run: {
        id: 'run-1',
        chainId: 'chain-1',
        userId: 'u1',
        status: 'FAILED',
        dslSnapshot: longDsl,
        steps: [],
      },
    });

    await expect(manager.resume('u1', 'chain-1', 'run-1')).rejects.toBeInstanceOf(
      BusinessException,
    );
    expect(write).not.toHaveBeenCalled();
  });
});
