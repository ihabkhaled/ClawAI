import { describe, expect, it, vi } from 'vitest';

import { RuntimeRunStoppedException } from '../../../common/errors';
import { ChatExecutionManager } from '../managers/chat-execution.manager';
import { estimateTokensFromText } from '../utilities/token-estimator.utility';

// Owner decision (2026-12-30): a stopped coding-agent call is charged for the words the live preview already showed.

type StoppedSettle = {
  contextAssembly: { buildPromptString: () => string };
  settlePaygHold: () => Promise<unknown>;
  settleStoppedAgentCall: (...args: unknown[]) => Promise<never>;
};

async function stoppedBill(answerPreview: object | undefined): Promise<unknown> {
  const manager = new ChatExecutionManager(
    {} as never,
    {} as never,
    { setExecutionManager: vi.fn() } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  ) as unknown as StoppedSettle;
  manager.contextAssembly = { buildPromptString: () => 'the question' };
  manager.settlePaygHold = vi
    .fn()
    .mockResolvedValue({ settledCost: undefined, recorded: Promise.resolve() });
  const context = { userId: 'u1', threadMessages: [], answerPreview };
  const call = { provider: 'OPENAI', model: 'm', context, startTime: 0, usedFallback: false };
  const error = await manager
    .settleStoppedAgentCall(call, {}, 'CHAT', undefined, undefined)
    .catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(RuntimeRunStoppedException);
  return (error as RuntimeRunStoppedException).billed;
}

describe('ChatExecutionManager stopped coding-agent call with a live preview', () => {
  it('charges the words the preview had shown as output', async () => {
    const shown = 'The words the owner had already read on screen.';

    await expect(stoppedBill({ shown: () => Promise.resolve(shown) })).resolves.toMatchObject({
      content: '',
      finishReason: 'cancelled',
      outputTokens: estimateTokensFromText(shown),
    });
  });

  it('charges no output when nothing was shown, or there was no preview', async () => {
    await expect(stoppedBill({ shown: () => Promise.resolve('') })).resolves.toMatchObject({
      outputTokens: 0,
    });
    await expect(stoppedBill(undefined)).resolves.toMatchObject({ outputTokens: 0 });
  });
});
