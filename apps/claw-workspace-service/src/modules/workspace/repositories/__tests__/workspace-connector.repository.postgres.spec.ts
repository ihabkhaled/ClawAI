import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import {
  ago,
  makeConnector,
  makeObject,
  uid,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-records.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { WorkspaceConnectorRepository } from '../workspace-connector.repository';

describe.skipIf(!specDatabaseUrl)('WorkspaceConnectorRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: WorkspaceConnectorRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new WorkspaceConnectorRepository(prisma);
  });

  afterAll(async () => close());

  const input = (userId: string): Parameters<WorkspaceConnectorRepository['create']>[0] => ({
    userId,
    name: uid('name'),
    provider: 'GITHUB',
  });

  it('stores a connector with defaults, lists and timestamps that come back unchanged', async () => {
    const lastSyncAt = new Date('2026-03-04T05:06:07.123Z');
    const before = Date.now();
    const created = await repository.create({
      ...input(uid('user')),
      scopes: ['repo', 'read:org'],
      metadata: { a: [1, null] },
      lastSyncAt,
    });
    const read = await repository.findById(created.id);

    expect(read).toEqual(created);
    expect(read).toMatchObject({
      status: 'PENDING_AUTH',
      permissionLevel: 'READ',
      scopes: ['repo', 'read:org'],
      metadata: { a: [1, null] },
      lastSyncAt,
    });
    expect(Math.abs((read?.createdAt.getTime() ?? 0) - before)).toBeLessThan(60_000);
    expect(await repository.findById('missing')).toBeNull();
    expect((await repository.findManyByIds([created.id])).map((c) => c.id)).toEqual([created.id]);
    expect(await repository.findManyByIds([])).toEqual([]);
  });

  it('refuses to create past the limit, even when two requests race', async () => {
    const userId = uid('user');
    const results = await Promise.all([
      repository.createWithinLimit(userId, input(userId), 1),
      repository.createWithinLimit(userId, input(userId), 1),
    ]);

    expect(results.filter((row) => row !== null)).toHaveLength(1);
    expect(await repository.createWithinLimit(userId, input(userId), 1)).toBeNull();
    expect(await repository.createWithinLimit(userId, input(userId), null)).not.toBeNull();
    expect(await repository.createWithinLimit(userId, input(userId), 5)).not.toBeNull();
  });

  it('returns only connected, enabled connectors of this user for the asked providers', async () => {
    const userId = uid('user');
    const connected = { userId, status: 'CONNECTED' } as const;
    const good = await makeConnector(prisma, connected);
    await makeConnector(prisma, { ...connected, isEnabled: false });
    await makeConnector(prisma, { ...connected, status: 'PAUSED' });
    await makeConnector(prisma, { ...connected, provider: 'SLACK' });
    await makeConnector(prisma, { status: 'CONNECTED' });

    const found = await repository.findUsableByUserAndProviders(userId, ['GITHUB' as never]);
    expect(found.map((c) => c.id)).toEqual([good.id]);
    expect(await repository.findUsableByUserAndProviders(userId, [])).toEqual([]);
  });

  it('pages and filters a user connectors with the latest health event and counts', async () => {
    const userId = uid('user');
    const older = await makeConnector(prisma, { userId, createdAt: ago(10_000) });
    const newer = await makeConnector(prisma, { userId, provider: 'SLACK', isEnabled: false });
    await repository.createHealthEvent({
      connectorId: older.id,
      status: 'CONNECTED',
      checkedAt: ago(9000),
    });
    const latest = await repository.createHealthEvent({
      connectorId: older.id,
      status: 'DEGRADED',
      latencyMs: 5,
    });
    await repository.createSyncRun({
      connectorId: older.id,
      status: 'RUNNING',
      objectType: 'ISSUE',
    });

    const first = await repository.findAllByUser(userId, { page: 1, pageSize: 1 });
    expect(first).toMatchObject({ total: 2, page: 1, pageSize: 1 });
    expect(first.data.map((c) => c.id)).toEqual([newer.id]);
    const second = await repository.findAllByUser(userId, { page: 2, pageSize: 1 });
    expect(second.data[0]).toMatchObject({
      id: older.id,
      healthEvents: [{ id: latest.id }],
      _count: { healthEvents: 2, syncRuns: 1 },
    });
    const filtered = await repository.findAllByUser(userId, {
      page: 1,
      pageSize: 10,
      isEnabled: false,
      provider: 'SLACK' as never,
      status: 'PENDING_AUTH' as never,
    });
    expect(filtered.data.map((c) => c.id)).toEqual([newer.id]);
    expect(filtered.total).toBe(1);

    expect(await repository.findByIdWithStats(older.id)).toMatchObject({
      healthEvents: [{ id: latest.id }],
      _count: { healthEvents: 2, syncRuns: 1 },
    });
    expect(await repository.findByIdWithStats('missing')).toBeNull();
    expect((await repository.findLatestHealthEvent(older.id))?.id).toBe(latest.id);
    expect((await repository.findHealthEventsByConnectorId(older.id, 1)).map((e) => e.id)).toEqual([
      latest.id,
    ]);
  });

  it('updates and deletes, and refuses a connector that does not exist', async () => {
    const connector = await makeConnector(prisma);

    expect((await repository.update(connector.id, { name: 'renamed' })).name).toBe('renamed');
    expect((await repository.updateCadence(connector.id, 900)).syncIntervalSeconds).toBe(900);
    const paused = await repository.markPaused(connector.id, 'why');
    expect(paused).toMatchObject({ status: 'PAUSED', pauseReason: 'why' });
    expect(paused.pausedAt).toBeInstanceOf(Date);
    expect((await repository.markPaused(connector.id, null)).pauseReason).toBe('why');
    expect(await repository.markResumed(connector.id)).toMatchObject({
      status: 'CONNECTED',
      pausedAt: null,
      pauseReason: null,
    });
    expect(await repository.markDegraded(connector.id, 'slow')).toMatchObject({
      status: 'DEGRADED',
      statusReason: 'slow',
    });
    const tickedAt = new Date('2026-05-05T10:11:12.345Z');
    await repository.markTick(connector.id, tickedAt);
    expect((await repository.findById(connector.id))?.lastTickAt).toEqual(tickedAt);

    expect((await repository.delete(connector.id)).id).toBe(connector.id);
    await expect(repository.delete(connector.id)).rejects.toThrow('WorkspaceConnector');
    await expect(repository.update(connector.id, {})).rejects.toThrow();
    await expect(repository.markTick(connector.id, tickedAt)).rejects.toThrow('WorkspaceConnector');
  });

  it('picks schedule and stale candidates by status, enablement and age', async () => {
    const fresh = await makeConnector(prisma, { status: 'CONNECTED', lastSyncAt: new Date() });
    const stale = await makeConnector(prisma, { status: 'CONNECTED', lastSyncAt: ago(7_200_000) });
    const never = await makeConnector(prisma, { status: 'DEGRADED' });
    const paused = await makeConnector(prisma, { status: 'PAUSED' });
    const pending = await makeConnector(prisma, { status: 'PENDING_AUTH' });
    const disabled = await makeConnector(prisma, { status: 'CONNECTED', isEnabled: false });

    const scheduled = (await repository.findScheduleCandidates()).map((c) => c.id);
    expect(scheduled).toEqual(expect.arrayContaining([fresh.id, stale.id, never.id]));
    expect(scheduled).not.toContain(paused.id);
    expect(scheduled).not.toContain(pending.id);
    expect(scheduled).not.toContain(disabled.id);

    const staleIds = (await repository.findStaleCandidates(ago(3_600_000))).map((c) => c.id);
    expect(staleIds).toEqual(expect.arrayContaining([stale.id, never.id]));
    expect(staleIds).not.toContain(fresh.id);
    expect(staleIds).not.toContain(paused.id);
    expect(staleIds).not.toContain(disabled.id);
  });

  it('records sync runs, finds the running one and fails only old orphans', async () => {
    const connector = await makeConnector(prisma);
    const base = { connectorId: connector.id, objectType: 'ISSUE' } as const;
    const orphan = await repository.createSyncRun({
      ...base,
      status: 'RUNNING',
      startedAt: new Date('2000-01-01T00:00:00Z'),
    });
    const live = await repository.createSyncRun({ ...base, status: 'RUNNING' });

    expect((await repository.findInFlightRun(connector.id))?.id).toBe(live.id);
    expect(
      await repository.markOrphanedRunsAsFailed(new Date('2001-01-01T00:00:00Z'), 'gone'),
    ).toBeGreaterThanOrEqual(1);
    const runs = await repository.findSyncRunsByConnectorId(connector.id, 5);
    expect(runs.map((run) => run.id)).toEqual([live.id, orphan.id]);
    expect(runs[1]).toMatchObject({
      status: 'FAILED',
      errorCode: 'OrphanedRunRecovered',
      errorMessage: 'gone',
    });
    expect(runs[0]?.status).toBe('RUNNING');
    expect(
      (await repository.updateSyncRun(live.id, { status: 'COMPLETED', durationMs: 12 })).durationMs,
    ).toBe(12);
    expect(await repository.findInFlightRun(connector.id)).toBeNull();
    await expect(repository.updateSyncRun('missing', {})).rejects.toThrow();

    await makeObject(prisma, connector);
    expect(await repository.getObjectCount(connector.id)).toBe(1);
  });
});
