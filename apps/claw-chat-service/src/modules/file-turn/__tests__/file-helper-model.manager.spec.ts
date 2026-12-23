// The model calls of a file step are the user's own calls: held, counted and paid for (owner
// decision; review billing). They go through ChatExecutionManager.callProvider like an answer.

import { HttpStatus } from '@nestjs/common';
import { PaygSurface, TokenLedgerContext } from '@claw/shared-types';
import { describe, expect, it, vi } from 'vitest';

import { BusinessException } from '../../../common/errors';
import { HARD_MAX_OUTPUT_TOKENS } from '../../chat-messages/constants/execution-fast-path.constants';
import { FileHelperModelManager } from '../managers/file-helper-model.manager';
import type { FileTurn } from '../types/file-turn.types';

const turn = {
  userId: 'user-1',
  threadId: 'thread-1',
  latest: { id: 'row-1', threadId: 'thread-1', role: 'USER', content: 'secret words' },
  reservation: { userMessageId: 'row-1', regenerateCounter: 2 },
} as unknown as FileTurn;
const question = {
  prompt: 'Summarize this.',
  workflow: 'platform_summary',
  part: '0',
  maxOutputTokens: 500,
  parse: (raw: string): string | null => (raw.startsWith('ok') ? raw : null),
};
const answer = (content: string, finishReason = 'stop'): object => ({ content, finishReason });

function build(...replies: (object | Error)[]) {
  const callProvider = vi.fn(async (..._call: unknown[]) => {
    const next = replies.shift();
    if (next instanceof Error) {
      throw next;
    }
    return next;
  });
  const writers = [
    { provider: 'GEMINI', model: 'writer-1' },
    { provider: 'OPENAI', model: 'writer-2' },
  ];
  const manager = new FileHelperModelManager({
    callProvider,
    fileWriters: async () => writers,
  } as never);
  return { manager, callProvider };
}

describe('FileHelperModelManager', () => {
  it('asks through the metered call, as this user, with this prompt only', async () => {
    const { manager, callProvider } = build(answer('ok done'));

    expect(await manager.ask(turn, question)).toBe('ok done');

    const call = callProvider.mock.calls[0] ?? [];
    expect(call.slice(0, 2)).toEqual(['GEMINI', 'writer-1']);
    expect(call[2]).toMatchObject({ userId: 'user-1' });
    expect(JSON.stringify(call[2])).toContain('Summarize this.');
    expect(JSON.stringify(call[2])).not.toContain('secret words');
    expect(call[7]).toMatchObject({ maxOutputTokens: 500 });
    expect(call[8]).toBe(TokenLedgerContext.FILE_GENERATION);
    expect(call[9]).toMatchObject({
      surface: PaygSurface.FILE_GENERATION,
      workflow: 'platform_summary',
      threadId: 'thread-1',
      requestId: 'filetry:row-1:2:h.platform_summary.0.0.500',
    });
  });

  it('gives a cut answer all the room once, under an id of its own', async () => {
    const { manager, callProvider } = build(answer('ok do', 'length'), answer('ok done'));

    expect(await manager.ask(turn, question)).toBe('ok done');

    const [first, second] = callProvider.mock.calls;
    expect(second?.[7]).toMatchObject({ maxOutputTokens: HARD_MAX_OUTPUT_TOKENS });
    expect((first?.[9] as { requestId: string }).requestId).not.toBe(
      (second?.[9] as { requestId: string }).requestId,
    );
  });

  it('goes on to the next writer after a failure or an unusable answer', async () => {
    const failed = build(new Error('down'), answer('ok two'));
    expect(await failed.manager.ask(turn, question)).toBe('ok two');
    expect(failed.callProvider.mock.calls[1]?.[1]).toBe('writer-2');

    const unusable = build(answer('sorry'), answer('sorry'));
    expect(await unusable.manager.ask(turn, question)).toBeNull();
  });

  it('stops at a refusal for lack of credit instead of trying a free way round', async () => {
    const refusal = new BusinessException('no credit', 'NO_CREDIT', HttpStatus.PAYMENT_REQUIRED);
    const { manager, callProvider } = build(refusal, answer('ok'));

    await expect(manager.ask(turn, question)).rejects.toBe(refusal);
    expect(callProvider).toHaveBeenCalledTimes(1);
  });
});
