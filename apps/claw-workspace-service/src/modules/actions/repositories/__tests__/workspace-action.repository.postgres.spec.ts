import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import {
  ago,
  makeConnector,
  uid,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-records.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { WorkspaceActionRepository } from '../workspace-action.repository';

describe.skipIf(!specDatabaseUrl)('WorkspaceActionRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: WorkspaceActionRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new WorkspaceActionRepository(prisma);
  });

  afterAll(async () => close());

  it('returns each action with its connector, scoped to the user', async () => {
    const connector = await makeConnector(prisma, { encryptedTokens: 'sealed' });
    const userId = connector.userId;
    const base = { userId, connectorId: connector.id, actionType: 'CREATE_ISSUE' } as const;
    const older = await repository.create({
      ...base,
      payload: { n: 1 },
      requestedAt: ago(10_000),
    });
    const newer = await repository.create({ ...base, payload: { n: 2 }, status: 'APPROVED' });

    const found = await repository.findById(older.id);
    expect(found).toMatchObject({ payload: { n: 1 }, connector: { id: connector.id } });
    expect(found?.connector).not.toHaveProperty('encryptedTokens');
    expect(await repository.findById('missing')).toBeNull();
    expect((await repository.findManyByIds([older.id, newer.id], userId)).length).toBe(2);
    expect(await repository.findManyByIds([older.id], uid('user'))).toEqual([]);

    const page = await repository.findAllByUser(userId, { page: 1, pageSize: 1 });
    expect(page.total).toBe(2);
    expect(page.data.map((a) => a.id)).toEqual([newer.id]);
    const filtered = await repository.findAllByUser(userId, {
      page: 1,
      pageSize: 10,
      status: 'PENDING_APPROVAL' as never,
      connectorId: connector.id,
    });
    expect(filtered.data.map((a) => a.id)).toEqual([older.id]);

    const updated = await repository.update(older.id, { status: 'REJECTED' });
    expect(updated).toMatchObject({ status: 'REJECTED', connector: { id: connector.id } });
    await expect(repository.update('missing', {})).rejects.toThrow('WorkspaceAction');
  });

  it('expires only pending actions whose time has passed', async () => {
    const connector = await makeConnector(prisma);
    const base = {
      userId: connector.userId,
      connectorId: connector.id,
      actionType: 'CREATE_ISSUE',
      payload: {},
    } as const;
    const due = await repository.create({ ...base, expiresAt: ago(60_000) });
    const later = await repository.create({ ...base, expiresAt: new Date(Date.now() + 60_000) });
    const open = await repository.create(base);
    const done = await repository.create({ ...base, status: 'EXECUTED', expiresAt: ago(60_000) });

    expect(await repository.expireStalePending()).toBeGreaterThanOrEqual(1);

    const status = async (id: string) => (await repository.findById(id))?.status;
    expect(await status(due.id)).toBe('EXPIRED');
    expect(await status(later.id)).toBe('PENDING_APPROVAL');
    expect(await status(open.id)).toBe('PENDING_APPROVAL');
    expect(await status(done.id)).toBe('EXECUTED');
  });
});
