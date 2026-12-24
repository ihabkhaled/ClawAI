import { describe, expect, it, vi } from 'vitest';

import { AnswerRepairManager } from '../managers/answer-repair.manager';

describe('repairing a lab answer whose media was refused', () => {
  it.each([undefined, true])('keeps the refusal notice (after a result: %s)', async (after) => {
    const create = vi.fn().mockResolvedValue({ id: 'new' });
    const source = {
      threadId: 'th-1',
      metadata: {
        mediaContentRefusal: 'CONTENT_NOT_ALLOWED',
        ...(after === undefined ? {} : { mediaContentRefusalAfterResult: after }),
      },
    };
    // One private step, called without the manager's many collaborators.
    const manager = Object.create(AnswerRepairManager.prototype) as AnswerRepairManager;
    Object.assign(manager, {
      chatMessagesRepository: { create, findById: vi.fn().mockResolvedValue(source) },
    });

    await manager['storeRepairedMessage'](
      'th-1',
      'repaired text',
      [],
      { actualProvider: 'p', actualModel: 'm' } as never,
      null,
      1,
      'msg-1',
    );

    const metadata = create.mock.calls[0]?.[0].metadata;
    expect(metadata.mediaContentRefusal).toBe('CONTENT_NOT_ALLOWED');
    expect(metadata.mediaContentRefusalAfterResult).toBe(after);
  });
});
