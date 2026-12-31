import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import type { AuthenticatedUser } from '../../../../common/types/auth.types';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { uid } from '../../../../infrastructure/database/prisma/__tests__/support/spec-records.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { AiActionApprovalManager } from '../../../ai-actions/managers/ai-action-approval.manager';
import { ImplHandoffController } from '../../controllers/impl-handoff.controller';
import { DecomposeFanoutManager } from '../decompose-fanout.manager';
import type { ImplHandoffManager } from '../impl-handoff.manager';

describe.skipIf(!specDatabaseUrl)('ticket planning queue reads on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
  });

  afterAll(async () => close());

  const queue = async (userId: string, actionKind: string, draftPayload: object) =>
    prisma.orm.public.AiActionApprovalQueue.create({
      userId,
      actionKind,
      status: 'APPROVED',
      draftPayload: draftPayload as never,
    });

  it('fans one approved decomposition out into a suggestion per subtask', async () => {
    const userId = uid('user');
    const entry = await queue(userId, 'DECOMPOSE', { subtasks: [{ title: 'a' }, { title: 'b' }] });
    const enqueueSuggestion = vi
      .fn()
      .mockResolvedValueOnce({ queueId: 'child' })
      .mockRejectedValueOnce(new Error('denied'));
    const manager = new DecomposeFanoutManager(prisma, {
      enqueueSuggestion,
    } as unknown as AiActionApprovalManager);

    const result = await manager.fanout({ queueId: entry.id, userId });

    expect(result).toEqual({
      parentQueueId: entry.id,
      createdQueueIds: ['child'],
      skippedCount: 0,
    });
    expect(enqueueSuggestion.mock.calls[0]?.[0]).toMatchObject({
      actionKind: 'CREATE_TICKET',
      draftPayload: { title: 'a', parentDecomposeQueueId: entry.id },
    });
    await expect(manager.fanout({ queueId: entry.id, userId: uid('user') })).rejects.toMatchObject({
      code: 'AI_ACTION_QUEUE_NOT_FOUND',
    });
  });

  it('refuses to hand off a queue entry of another user', async () => {
    const entry = await queue(uid('user'), 'DRAFT', {});
    const handoff = vi.fn();
    const controller = new ImplHandoffController(
      { handoff } as unknown as ImplHandoffManager,
      prisma,
    );

    await expect(
      controller.initiate({ id: uid('user') } as AuthenticatedUser, entry.id, { mode: 'CHAT' }),
    ).rejects.toThrow();
    expect(handoff).not.toHaveBeenCalled();
  });
});
