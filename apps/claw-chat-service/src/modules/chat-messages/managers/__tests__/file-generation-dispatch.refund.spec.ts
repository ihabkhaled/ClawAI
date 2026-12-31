import { describe, expect, it, vi } from 'vitest';

import { FILE_TRY_REFUNDED_TEXT } from '../../constants/file-try-refund.constants';
import { FileGenerationDispatchManager } from '../file-generation-dispatch.manager';

// ADR-319: when no file comes out through our fault, the model tokens of the try are given back, the writer's call is
// named by its try so they can be found, and the reply says nothing was charged only once the refund is recorded.
const THREAD = [
  { id: 'msg-1', role: 'USER', content: 'make me a file about cats', threadId: 't1' },
];

function setup(
  writerContent: string,
  { refund = { state: 'REFUNDED', tokens: 1_069, creditMicroUsd: 0 }, reservationId = 'r1' } = {},
) {
  const access = {
    reserveFeature: vi.fn().mockResolvedValue({ allowed: true, reservationId }),
    settleFeature: vi.fn(),
    allowedAutomaticModels: async (_userId: string, models: unknown[]) => models,
    refundFileTry: vi.fn().mockResolvedValue(refund),
  };
  const callProvider = vi.fn().mockResolvedValue({
    content: writerContent,
    provider: 'OLLAMA',
    model: 'm',
    latencyMs: 1,
    usedFallback: false,
  });
  const generate = vi.fn().mockResolvedValue('gen-1');
  const manager = new FileGenerationDispatchManager(
    { log: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() } as never,
    access as never,
    { resolve: vi.fn().mockResolvedValue([{ provider: 'OLLAMA', model: 'm' }]) } as never,
    undefined,
    callProvider,
    { generate } as never,
  );
  const run = () =>
    manager.callFileGenerationService(
      { userId: 'u1', threadMessages: THREAD, memories: [] } as never,
      Date.now(),
      false,
    );
  return { run, access, callProvider, generate };
}

describe('FileGenerationDispatchManager: the tokens of a try that made no file (ADR-319)', () => {
  it('names the writer call by its try', async () => {
    const { run, callProvider } = setup('Cats sleep for most of the day.');

    await run();

    const options = callProvider.mock.calls[0]?.[9] as { requestId: string };
    expect(options.requestId).toMatch(/^filetry:msg-1:0:w\.0\.[0-9a-f]{32}$/u);
  });

  it('marks the writer call as one that makes a file, so it is not told that text makes none', async () => {
    const { run, callProvider } = setup('Cats sleep for most of the day.');

    await run();

    expect(callProvider.mock.calls[0]?.[2]).toMatchObject({ writesFile: true });
  });

  it('gives the tokens back when the model wrote nothing usable, and says so once it is recorded', async () => {
    const { run, access } = setup('   ');

    const response = await run();

    expect(access.settleFeature).toHaveBeenCalledWith('r1', 'RELEASE', {
      reason: 'HANDED_OVER',
      code: 'NO_CONTENT',
    });
    expect(access.refundFileTry).toHaveBeenCalledWith('u1', {
      userMessageId: 'msg-1',
      regenerateCounter: 0,
    });
    expect(response.content.endsWith(FILE_TRY_REFUNDED_TEXT.en)).toBe(true);
  });

  it('says nothing about a refund that is not recorded yet, and the turn still succeeds', async () => {
    const { run, access } = setup('   ', { refund: { state: 'PENDING' } as never });

    const response = await run();

    expect(access.refundFileTry).toHaveBeenCalledOnce();
    expect(response.content).not.toContain(FILE_TRY_REFUNDED_TEXT.en);
    expect(response.fileGenerationId).toBeUndefined();
  });

  it('survives a refund call that throws', async () => {
    const { run, access } = setup('   ');
    access.refundFileTry.mockRejectedValue(new Error('auth-service away'));

    const response = await run();

    expect(response.content).not.toContain(FILE_TRY_REFUNDED_TEXT.en);
  });

  it('gives them back when file-generation-service is away', async () => {
    const { run, generate, access } = setup('Cats sleep for most of the day.');
    generate.mockRejectedValue(new Error('ECONNREFUSED'));

    const response = await run();

    expect(access.settleFeature).toHaveBeenCalledWith('r1', 'RELEASE', { reason: 'BUSY' });
    expect(access.refundFileTry).toHaveBeenCalledOnce();
    expect(response.content.endsWith(FILE_TRY_REFUNDED_TEXT.en)).toBe(true);
  });

  it('keeps them when the writer answered with words of its own, which the user is shown', async () => {
    const { run, access } = setup("I'm sorry, I can't help with that request.");

    await run();

    expect(access.settleFeature).toHaveBeenCalledWith('r1', 'RELEASE', {
      reason: 'HANDED_OVER',
      code: 'WRITER_DECLINED',
    });
    expect(access.refundFileTry).not.toHaveBeenCalled();
  });

  it('leaves the refund to the background job when the writer threw: the turn fails as before and says nothing', async () => {
    const { run, access, callProvider } = setup('x');
    callProvider.mockRejectedValue(new Error('provider boom'));

    await expect(run()).rejects.toThrow();

    expect(access.settleFeature).toHaveBeenCalledWith('r1', 'RELEASE', {
      code: 'INTERNAL_ERROR',
    });
    expect(access.refundFileTry).not.toHaveBeenCalled();
  });

  it('asks for no refund for a user who is not metered', async () => {
    const { run, access } = setup('   ', { reservationId: null as never });

    await run();

    expect(access.refundFileTry).not.toHaveBeenCalled();
  });
});
