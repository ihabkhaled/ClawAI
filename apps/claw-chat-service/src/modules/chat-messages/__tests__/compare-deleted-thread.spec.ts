import { Logger } from '@nestjs/common';
import { vi } from 'vitest';

import { ParallelExecutionManager } from '../managers/parallel-execution.manager';

// A user who deletes a chat while its comparison is still running makes both writes of the background task fail
// (the thread is gone). The second failure had no handler: it became an unhandled rejection and ended the whole
// chat process, and every other user's requests with it (found live on 2026-11-30).
describe('compare background task when the thread was deleted', () => {
  const run = async (): Promise<{ emitError: ReturnType<typeof vi.fn> }> => {
    const emitError = vi.fn();
    const manager = Object.create(ParallelExecutionManager.prototype) as ParallelExecutionManager;
    Object.assign(manager, {
      logger: new Logger('spec'),
      chatStreamService: { emitProgressStage: vi.fn(), emitCompletion: vi.fn(), emitError },
      buildContext: vi.fn().mockRejectedValue(new Error('thread not found')),
      storeAssistantMessages: vi.fn().mockRejectedValue(new Error('ForeignKeyConstraintViolation')),
    });

    const background = Reflect.get(manager, 'executeInBackground') as (
      ...args: unknown[]
    ) => Promise<void>;
    await background.call(
      manager,
      'user-1',
      'thread-1',
      'group-1',
      'question',
      [{ provider: 'GEMINI', model: 'gemini-2.5-flash' }],
      { enabled: false },
      { enabled: false },
    );
    return { emitError };
  };

  it('never rejects, so the process survives', async () => {
    await expect(run()).resolves.toBeDefined();
  });

  it('still tells the open stream that the run failed', async () => {
    const { emitError } = await run();

    expect(emitError).toHaveBeenCalledWith('thread-1', expect.stringContaining('failed'));
  });
});
