import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import {
  ago,
  uid,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-records.helper';
import type { CreateWorkspaceEventInput } from '../../types/workspace-event-repository.types';
import { WorkspaceEventRepository } from '../workspace-event.repository';

describe.skipIf(!specDatabaseUrl)('WorkspaceEventRepository on PostgreSQL', () => {
  let repository: WorkspaceEventRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    repository = new WorkspaceEventRepository(database.prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const input = (connectorId: string): CreateWorkspaceEventInput => ({
    connectorId,
    provider: 'GITHUB',
    eventType: 'push',
    resourceType: 'ISSUE',
    resourceExternalId: '1',
    occurredAt: ago(1000),
    correlationId: 'c',
    idempotencyKey: uid('key'),
    payload: { a: [1] },
    payloadHash: 'h',
    sourceDeliveryId: null,
  });

  it('creates an event once, marks it and lists by connector', async () => {
    const connectorId = uid('connector');
    const data = input(connectorId);
    const first = await repository.createIfNew(data);
    const again = await repository.createIfNew(data);
    const next = await repository.createIfNew(input(connectorId));

    expect(first.created).toBe(true);
    expect(again).toMatchObject({ created: false, event: { id: first.event.id } });
    expect(first.event).toMatchObject({ payload: { a: [1] }, processingStatus: 'PENDING' });
    expect(first.event.occurredAt).toEqual(data.occurredAt);

    await repository.markStatus(first.event.id, 'FAILED', 'bad');
    const listed = await repository.list({ connectorId, provider: 'GITHUB', eventType: 'push' });
    expect(listed.map((e) => e.id)).toEqual([next.event.id, first.event.id]);
    expect(listed[1]).toMatchObject({ processingStatus: 'FAILED', processingError: 'bad' });
    await repository.markStatus(first.event.id, 'PROCESSED');
    expect((await repository.list({ connectorId, limit: 2 }))[1]?.processingError).toBeNull();
    expect(await repository.list({ connectorId, limit: 1 })).toHaveLength(1);
    await expect(repository.markStatus('missing', 'FAILED')).rejects.toThrow('WorkspaceEvent');
  });
});
