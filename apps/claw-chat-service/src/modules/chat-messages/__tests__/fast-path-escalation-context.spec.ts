import { describe, expect, it, vi } from 'vitest';

import { CandidateChainManager } from '../managers/candidate-chain.manager';

describe('fast-path escalation on a search-first turn', () => {
  it('keeps what search-first found, so no second search is paid for', async () => {
    const full = { systemPrompt: 'base', workspaceCitations: ['a', 'b'] };
    const searched = {
      systemPrompt: 'base plus web results',
      workspaceCitations: ['a'],
      ownSearchRan: true,
    };
    const maybeEscalateFastPath = vi
      .fn()
      .mockResolvedValue({ response: { finishReason: 'cancelled' }, escalated: false });
    // One private step, called without the manager's many collaborators.
    const manager = Object.create(CandidateChainManager.prototype) as CandidateChainManager;
    Object.assign(manager, {
      review: { maybeEscalateFastPath },
      invokeProviderWithProgress: vi.fn().mockResolvedValue({ content: 'x' }),
      failOnProviderErrorEnvelope: () => null,
    });

    await manager['runCandidateInner']({
      context: full,
      executionContext: searched,
      executionOptions: { fastPathEnabled: true },
    } as never);

    expect(maybeEscalateFastPath.mock.calls[0]?.[2]).toEqual({
      ...searched,
      workspaceCitations: ['a', 'b'],
    });
  });
});
