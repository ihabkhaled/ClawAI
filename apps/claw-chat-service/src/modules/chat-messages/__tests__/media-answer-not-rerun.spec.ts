import { Logger } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { MediaKind } from '../enums/media-kind.enum';
import { AnswerReviewManager } from '../managers/answer-review.manager';
import type { LlmResponse } from '../types/execution.types';

/** A reply that carries made media is short by nature: it must never be answered again. */
describe('a short reply that carries media', () => {
  function review(status: string) {
    const callProvider = vi.fn().mockResolvedValue({ content: 'again' });
    const manager = new AnswerReviewManager(
      new Logger('t'),
      { emitStreamEvent: vi.fn(), emitProgress: vi.fn() } as never,
      {} as never,
      {} as never,
      callProvider,
      vi.fn(),
    );
    const response = {
      content: 'Your media is below.',
      provider: 'GEMINI',
      model: 'm',
      mediaGenerations: [{ kind: MediaKind.IMAGE, id: 'g1', status, prompt: 'p' }],
    } as unknown as LlmResponse;
    const run = manager.maybeEscalateFastPath(
      response,
      { provider: 'GEMINI', model: 'm' },
      { userId: 'u', threadMessages: [] } as never,
      { messageId: 'm1', routingMode: 'AUTO' } as never,
      { fastPathEnabled: true } as never,
      undefined,
      Date.now(),
      0,
    );
    return { run, callProvider };
  }

  it('is not escalated when something was made', async () => {
    const { run, callProvider } = review('completed');
    await expect(run).resolves.toMatchObject({ escalated: false });
    expect(callProvider).not.toHaveBeenCalled();
  });

  it('is still escalated when everything failed', async () => {
    const { run, callProvider } = review('failed');
    await run;
    expect(callProvider).toHaveBeenCalled();
  });
});
