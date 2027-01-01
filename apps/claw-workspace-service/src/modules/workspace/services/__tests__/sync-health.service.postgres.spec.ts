import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import {
  ago,
  makeConnector,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-records.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { WorkspaceSyncSchedulerManager } from '../../managers/workspace-sync-scheduler.manager';
import { SyncHealthService } from '../sync-health.service';

describe.skipIf(!specDatabaseUrl)('SyncHealthService on PostgreSQL', () => {
  let prisma: PrismaService;
  let service: SyncHealthService;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    service = new SyncHealthService(prisma, {
      getLastTickAt: () => new Date(),
      getCadenceForProvider: () => 600,
    } as unknown as WorkspaceSyncSchedulerManager);
  });

  afterAll(async () => close());

  it('computes success rate, average duration and active runs from the last day', async () => {
    const connector = await makeConnector(prisma, { status: 'DEGRADED', lastSyncAt: ago(1000) });
    const run = async (
      status: 'COMPLETED' | 'FAILED' | 'RUNNING',
      durationMs: number | null,
      startedAt = new Date(),
    ) =>
      prisma.orm.public.WorkspaceSyncRun.create({
        connectorId: connector.id,
        objectType: 'ISSUE',
        status,
        durationMs,
        startedAt,
      });
    await run('COMPLETED', 100);
    await run('COMPLETED', 201);
    await run('FAILED', 300);
    await run('RUNNING', null);
    await run('FAILED', 9000, ago(3 * 86_400_000));

    const dashboard = await service.getDashboard();
    const row = dashboard.connectors.find((c) => c.connectorId === connector.id);

    expect(row).toMatchObject({
      successRate24h: 0.5,
      activeRunCount: 1,
      consecutiveFailures: 1,
      cadenceSeconds: 600,
      freshnessBand: 'FRESH',
    });
    // The mean of the per-status means: COMPLETED 150.5 and FAILED 300.
    expect(row?.averageDurationMs).toBe(225);
    expect(dashboard.scheduler.activeRuns).toBeGreaterThanOrEqual(1);
  });

  it('counts degraded, paused, stale and running work', async () => {
    const before = await service.getInternalHealth();
    await makeConnector(prisma, { status: 'DEGRADED' });
    await makeConnector(prisma, { status: 'PAUSED' });

    const after = await service.getInternalHealth();

    expect(after.degradedConnectors).toBeGreaterThan(before.degradedConnectors);
    expect(after.pausedConnectors).toBeGreaterThan(before.pausedConnectors);
    expect(after.staleConnectors).toBeGreaterThan(0);
    expect(after.schedulerAlive).toBe(true);
  });
});
