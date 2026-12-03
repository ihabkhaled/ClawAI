import { describe, expect, it } from 'vitest';

import {
  QUERY_POLL_ERROR_MAX_ATTEMPTS,
  QUERY_POLL_LIVE_MS,
} from '@/constants/query-policy.constants';
import { CHAIN_RUN_FOLLOW_MAX_POLLS } from '@/constants/workspace-chain.constants';
import type { WorkspaceChainRun } from '@/types';
import { chainRunPollInterval } from '@/utilities/workspace-chain.utility';

function makeRun(status: string): WorkspaceChainRun {
  return {
    id: 'run-1',
    chainId: 'chain-1',
    userId: 'user-1',
    status,
    error: null,
    wasResumed: false,
    startedAt: null,
    finishedAt: null,
    createdAt: '2026-12-03T10:00:00.000Z',
    updatedAt: '2026-12-03T10:00:00.000Z',
  };
}

describe('chainRunPollInterval', () => {
  const base = { data: [makeRun('RUNNING')], dataUpdateCount: 1, errorUpdateCount: 0 };

  it('polls while the run is going, also before the list has it', () => {
    expect(chainRunPollInterval(base, 'run-1')).toBe(QUERY_POLL_LIVE_MS);
    expect(chainRunPollInterval({ ...base, data: undefined }, 'run-1')).toBe(QUERY_POLL_LIVE_MS);
  });

  it('stops once the run ended', () => {
    expect(chainRunPollInterval({ ...base, data: [makeRun('COMPLETED')] }, 'run-1')).toBe(false);
  });

  it('is bounded when the backend keeps failing or the run never ends', () => {
    expect(
      chainRunPollInterval({ ...base, errorUpdateCount: QUERY_POLL_ERROR_MAX_ATTEMPTS }, 'run-1'),
    ).toBe(false);
    expect(
      chainRunPollInterval({ ...base, dataUpdateCount: CHAIN_RUN_FOLLOW_MAX_POLLS }, 'run-1'),
    ).toBe(false);
  });
});
