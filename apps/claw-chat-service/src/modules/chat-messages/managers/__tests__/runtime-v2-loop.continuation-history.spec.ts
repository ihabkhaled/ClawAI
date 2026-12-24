import { type Mock, vi } from 'vitest';
import { chatSettingsRegistry } from '../../../tunable-settings/settings/chat.settings';
import { RuntimeV2LoopManager } from '../runtime-v2-loop.manager';

/**
 * Every continuation must carry the question the run was started for.
 *
 * Each tool call appends two rows, so a long run fills the window with its own tool traffic.
 * The question is then read separately and put first.
 */
describe('RuntimeV2LoopManager continuation history', () => {
  const originId = 'message_origin';
  const windowSize = chatSettingsRegistry.settings.agentHistoryMessages.default;

  function transcript(count: number): { id: string; content: string }[] {
    return Array.from({ length: count }, (_, index) => ({
      id: `message_${String(index)}`,
      content: `tool record ${String(index)}`,
    }));
  }

  function loopWith(stored: { id: string; content: string }[]): {
    history: () => Promise<{ id: string }[]>;
    findById: Mock;
  } {
    // findRecentByThreadId returns newest first, which the manager reverses.
    const findById = vi.fn().mockResolvedValue(null);
    const messages = {
      findRecentByThreadId: vi
        .fn()
        .mockImplementation((_threadId: string, limit: number) =>
          Promise.resolve([...stored].reverse().slice(0, limit)),
        ),
      findById,
    };
    const loop = new RuntimeV2LoopManager(
      messages as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    return {
      findById,
      history: () =>
        (
          loop as unknown as {
            continuationHistory: (bound: unknown) => Promise<{ id: string }[]>;
          }
        ).continuationHistory({ threadId: 'thread_1', messageId: originId }),
    };
  }

  it('keeps the question in view once the tool trail is longer than the window', async () => {
    const origin = { id: originId, content: 'Write ClawAI_Full_context.md' };
    const { findById, history } = loopWith([origin, ...transcript(windowSize + 4)]);

    findById.mockResolvedValue(origin);

    const result = await history();

    expect(result).toHaveLength(windowSize);
    expect(result[0]?.id).toBe(originId);
  });

  it('leaves a window that already contains the question alone', async () => {
    const origin = { id: originId, content: 'Write ClawAI_Full_context.md' };
    const { findById, history } = loopWith([origin, ...transcript(3)]);

    const result = await history();

    expect(result).toHaveLength(4);
    expect(result[0]?.id).toBe(originId);
    expect(findById).not.toHaveBeenCalled();
  });

  it('reads the origin when the trail has pushed it out of the fetch entirely', async () => {
    const { findById, history } = loopWith(transcript(windowSize + 5));
    findById.mockResolvedValue({ id: originId, content: 'Write ClawAI_Full_context.md' });

    const result = await history();

    expect(findById).toHaveBeenCalledWith(originId);
    expect(result[0]?.id).toBe(originId);
    expect(result).toHaveLength(windowSize);
  });
});
