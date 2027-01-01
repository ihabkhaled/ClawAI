import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { uid } from '../../../../infrastructure/database/prisma/__tests__/support/spec-records.helper';
import { ImplHandoffRepository } from '../impl-handoff.repository';

describe.skipIf(!specDatabaseUrl)('ImplHandoffRepository on PostgreSQL', () => {
  let repository: ImplHandoffRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    repository = new ImplHandoffRepository(database.prisma);
    close = database.close;
  });

  afterAll(async () => close());

  it('moves a handoff to delivered or failed and lists by status, newest first', async () => {
    const userId = uid('user');
    const input = { sourceQueueId: uid('q'), userId, mode: 'CHAT', briefSnippet: 'b' } as const;
    const first = await repository.create(input);
    const second = await repository.create(input);

    expect(first).toMatchObject({ status: 'PENDING', deliveredAt: null });
    const failed = await repository.markFailed(first.id, 'no thread');
    expect(failed).toMatchObject({ status: 'FAILED', errorMessage: 'no thread' });
    const delivered = await repository.markDelivered(first.id, { targetThreadId: 't1' });
    expect(delivered).toMatchObject({
      status: 'DELIVERED',
      targetThreadId: 't1',
      errorMessage: null,
    });
    expect(delivered.deliveredAt).toBeInstanceOf(Date);
    expect((await repository.findById(first.id))?.status).toBe('DELIVERED');

    expect((await repository.listForUser(userId, undefined, 10)).map((h) => h.id)).toEqual([
      second.id,
      first.id,
    ]);
    expect((await repository.listForUser(userId, 'PENDING', 10)).map((h) => h.id)).toEqual([
      second.id,
    ]);
    expect(await repository.listForUser(userId, undefined, 0)).toHaveLength(1);
    await expect(repository.markFailed('missing', 'x')).rejects.toThrow('ImplPromptHandoff');
    await expect(repository.markDelivered('missing', {})).rejects.toThrow('ImplPromptHandoff');
  });
});
