import { vi } from 'vitest';
import { FeedbackStatus } from '@claw/shared-types';

import { bulkUpdateFeedbackStatusSchema } from '../../dto/bulk-update-feedback-status.dto';
import { FeedbackManager } from '../feedback.manager';

import type { UserIdentityClient } from '../../clients/user-identity.client';
import type { FeedbackRepository } from '../../repositories/feedback.repository';

const open = 'a'.repeat(24);
const archived = 'b'.repeat(24);
const missing = 'c'.repeat(24);

function build() {
  const repository = {
    findById: vi.fn(async (id: string) =>
      id === missing
        ? null
        : { status: id === archived ? FeedbackStatus.ARCHIVED : FeedbackStatus.OPEN },
    ),
    applyStatusChange: vi.fn().mockResolvedValue(null),
  };
  const manager = new FeedbackManager(
    repository as unknown as FeedbackRepository,
    {} as UserIdentityClient,
  );
  return { manager, repository };
}

describe('bulk status change', () => {
  it('applies the single-change rules and history per ticket and reports the refused ones', async () => {
    const { manager, repository } = build();

    const result = await manager.bulkChangeStatus('admin-1', 'admin@example.com', {
      ids: [open, archived, missing, open],
      status: FeedbackStatus.CLOSED,
    });

    expect(result).toEqual({
      changed: 1,
      failed: [
        { id: archived, code: 'FEEDBACK_INVALID_TRANSITION' },
        { id: missing, code: 'FEEDBACK_NOT_FOUND' },
      ],
    });
    expect(repository.applyStatusChange).toHaveBeenCalledTimes(1);
    expect(repository.applyStatusChange.mock.calls[0]?.[1].history).toMatchObject({
      action: 'STATUS_CHANGED',
      actorId: 'admin-1',
      toStatus: FeedbackStatus.CLOSED,
    });
  });

  it('keeps going when the database fails for one ticket', async () => {
    const { manager, repository } = build();
    repository.applyStatusChange.mockRejectedValueOnce(new Error('down'));

    const result = await manager.bulkChangeStatus('admin-1', 'admin@example.com', {
      ids: [open, 'd'.repeat(24)],
      status: FeedbackStatus.ARCHIVED,
    });

    expect(result).toEqual({ changed: 1, failed: [{ id: open, code: 'FEEDBACK_UPDATE_FAILED' }] });
  });

  it.each([
    ['no ids', []],
    ['too many ids', Array.from({ length: 101 }, () => open)],
    ['a non-id', ['../../etc']],
    ['an operator object', [{ $ne: null }]],
  ])('rejects %s', (_label, ids) => {
    expect(
      bulkUpdateFeedbackStatusSchema.safeParse({ ids, status: FeedbackStatus.CLOSED }).success,
    ).toBe(false);
  });
});
