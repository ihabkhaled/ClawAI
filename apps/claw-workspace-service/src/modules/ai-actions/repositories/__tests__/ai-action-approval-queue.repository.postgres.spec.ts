import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import {
  ago,
  uid,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-records.helper';
import type { CreateQueueRowInput } from '../../types/ai-action-policy.types';
import { AiActionApprovalQueueRepository } from '../ai-action-approval-queue.repository';

describe.skipIf(!specDatabaseUrl)('AiActionApprovalQueueRepository on PostgreSQL', () => {
  let repository: AiActionApprovalQueueRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    repository = new AiActionApprovalQueueRepository(database.prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const row = (userId: string, extra: Partial<CreateQueueRowInput> = {}) =>
    repository.create({
      userId,
      connectorId: null,
      actionKind: 'DRAFT',
      provider: 'GMAIL' as never,
      status: 'PENDING_APPROVAL' as never,
      draftPayload: { text: 'hi' },
      riskLabel: 'LOW',
      riskScore: 1,
      riskReasons: ['r'],
      matchedPolicyId: null,
      matchedPolicyName: null,
      generatedBy: { mode: 'AUTO' },
      sourceObjectId: null,
      expiresAt: null,
      ...extra,
    });

  it('stores the payload and finds a row only for its owner', async () => {
    const userId = uid('user');
    const created = await row(userId, { rejectionReason: 'x' });

    expect(created).toMatchObject({
      draftPayload: { text: 'hi' },
      riskReasons: ['r'],
      rejectionReason: 'x',
    });
    expect(await repository.findById(created.id)).toEqual(created);
    expect((await repository.findByIdAndUser(created.id, userId))?.id).toBe(created.id);
    expect(await repository.findByIdAndUser(created.id, uid('user'))).toBeNull();
  });

  it('walks every row once, newest first, through the cursor', async () => {
    const userId = uid('user');
    const made: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      made.push((await row(userId)).id);
    }
    await row(userId, { actionKind: 'SUMMARIZE', riskLabel: 'HIGH' });
    const filters = { userId, actionKind: 'DRAFT', limit: 2, riskLabel: 'LOW' as const };

    const seen: string[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < 4; i += 1) {
      const page = await repository.list({ ...filters, cursor });
      if (page.length === 0) break;
      seen.push(...page.map((r) => r.id));
      cursor = page.at(-1)?.id;
    }

    expect(seen).toEqual([...made].reverse());
    expect(await repository.list({ ...filters, cursor: 'missing' })).toEqual([]);
    expect(await repository.list({ userId, status: 'REJECTED' as never, limit: 5 })).toEqual([]);
    expect(await repository.list({ userId, provider: 'GMAIL' as never, limit: 50 })).toHaveLength(
      6,
    );
  });

  it('updates only the fields it was given', async () => {
    const userId = uid('user');
    const created = await row(userId, { rejectionReason: 'keep' });

    const updated = await repository.updateStatus(created.id, 'FAILED', {
      editedPayload: { text: 'new' },
      errorMessage: 'boom',
      workspaceActionId: 'action-1',
    });

    expect(updated).toMatchObject({
      status: 'FAILED',
      editedPayload: { text: 'new' },
      errorMessage: 'boom',
      workspaceActionId: 'action-1',
      rejectionReason: 'keep',
    });
    expect(updated.statusChangedAt.getTime()).toBeGreaterThanOrEqual(
      created.statusChangedAt.getTime(),
    );
    expect(
      (await repository.updateStatus(created.id, 'REJECTED', { rejectionReason: 'no' }))
        .rejectionReason,
    ).toBe('no');
    await expect(repository.updateStatus('missing', 'FAILED')).rejects.toThrow(
      'AiActionApprovalQueue',
    );
  });

  it('finds expired pending rows and active duplicates', async () => {
    const userId = uid('user');
    const source = uid('object');
    const older = await row(userId, { expiresAt: ago(120_000) });
    const due = await row(userId, { expiresAt: ago(60_000), sourceObjectId: source });
    const later = await row(userId, { expiresAt: new Date(Date.now() + 60_000) });
    const rejected = await row(userId, { expiresAt: ago(60_000), status: 'REJECTED' as never });

    const expired = (await repository.findExpired(new Date(), 1000))
      .filter((r) => r.userId === userId)
      .map((r) => r.id);
    expect(expired).toEqual([older.id, due.id]);
    expect(expired).not.toContain(later.id);
    expect(expired).not.toContain(rejected.id);

    expect(await repository.existsActiveForSourceAndKind(userId, source, 'DRAFT')).toBe(true);
    expect(await repository.existsActiveForSourceAndKind(userId, source, 'SUMMARIZE')).toBe(false);
    await repository.updateStatus(due.id, 'REJECTED');
    expect(await repository.existsActiveForSourceAndKind(userId, source, 'DRAFT')).toBe(false);
  });
});
