import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { CapabilityClass } from '../../../../common/enums/capability-class.enum';
import { CapabilityInvocationStatus } from '../../../../common/enums/capability-invocation-status.enum';
import {
  agentRows,
  at,
  DAY_MS,
} from '../../../../infrastructure/database/prisma/__tests__/support/agent-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { CapabilityInvocationRepository } from '../capability-invocation.repository';

describe.skipIf(!specDatabaseUrl)('CapabilityInvocationRepository on PostgreSQL', () => {
  let repository: CapabilityInvocationRepository;
  let rows: ReturnType<typeof agentRows>;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    repository = new CapabilityInvocationRepository(database.prisma);
    rows = agentRows(database.prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const invoke = (userId: string, over: Record<string, unknown> = {}) =>
    repository.create({
      userId,
      deviceId: randomUUID(),
      capabilityClass: CapabilityClass.FILESYSTEM,
      capabilityOperation: 'READ',
      targetDescriptor: { path: '/tmp/a' },
      requiredScopes: ['fs:read'],
      blastRadius: 'SINGLE_RESOURCE',
      reversibility: 'REVERSIBLE',
      payload: { n: 1 },
      expiresAt: at(DAY_MS),
      ...over,
    });

  it('round-trips the json fields and hides another user’s invocation', async () => {
    const userId = randomUUID();
    const created = await invoke(userId, { undoPlan: { restore: true } });

    expect(created).toMatchObject({
      status: CapabilityInvocationStatus.PENDING_APPROVAL,
      requiredScopes: ['fs:read'],
      undoPlan: { restore: true },
    });
    expect(await repository.findById(created.id)).toEqual(created);
    expect(await repository.findByIdForUser(created.id, userId)).toEqual(created);
    expect(await repository.findByIdForUser(created.id, randomUUID())).toBeNull();
    expect(await repository.findById(randomUUID())).toBeNull();
  });

  it('updates a row and stores JSON null when the undo plan is cleared', async () => {
    const { id } = await invoke(randomUUID(), { undoPlan: { restore: true } });

    const done = await repository.update(id, {
      status: CapabilityInvocationStatus.EXECUTED,
      executionResult: { ok: true },
      completedAt: new Date('2030-01-02T03:04:05.000Z'),
    });
    expect(done).toMatchObject({ executionResult: { ok: true }, undoPlan: { restore: true } });
    expect(done.completedAt?.toISOString()).toBe('2030-01-02T03:04:05.000Z');

    const cleared = await repository.update(id, {
      undoPlan: null,
      executionError: 'none',
      executionResult: { ok: false },
      completedAt: new Date('2031-01-02T03:04:05.000Z'),
    });
    expect(cleared).toMatchObject({
      undoPlan: null,
      executionError: 'none',
      executionResult: { ok: false },
    });
    expect(cleared.completedAt?.toISOString()).toBe('2031-01-02T03:04:05.000Z');
    await expect(repository.update(randomUUID(), { executionError: 'a' })).rejects.toThrow(
      'CapabilityInvocation',
    );
  });

  it('lists a device’s approved, unexpired work oldest first up to the limit', async () => {
    const userId = randomUUID();
    const deviceId = randomUUID();
    const first = await invoke(userId, {
      deviceId,
      status: CapabilityInvocationStatus.APPROVED,
      createdAt: at(-DAY_MS),
    });
    const second = await invoke(userId, {
      deviceId,
      status: CapabilityInvocationStatus.AUTO_APPROVED,
    });
    await invoke(userId, { deviceId });
    await invoke(userId, {
      deviceId,
      status: CapabilityInvocationStatus.APPROVED,
      expiresAt: at(-DAY_MS),
    });

    const active = await repository.findActiveForDevice(deviceId);
    expect(active.map((row) => row.id)).toEqual([first.id, second.id]);
    expect(await repository.findActiveForDevice(deviceId, 1)).toHaveLength(1);
  });

  it('lists only the owner’s rows, newest first, with every filter', async () => {
    const userId = randomUUID();
    const recipeRunId = randomUUID();
    const deviceId = randomUUID();
    const old = await invoke(userId, { createdAt: at(-DAY_MS), recipeRunId, deviceId });
    const fresh = await invoke(userId, { capabilityClass: CapabilityClass.TERMINAL });
    await invoke(randomUUID(), { recipeRunId, deviceId });

    const all = await repository.list({ page: 1, pageSize: 10 }, userId);
    expect(all.total).toBe(2);
    expect(all.data.map((row) => row.id)).toEqual([fresh.id, old.id]);
    const filtered = await repository.list(
      {
        page: 1,
        pageSize: 10,
        recipeRunId,
        deviceId,
        capabilityClass: CapabilityClass.FILESYSTEM,
        status: CapabilityInvocationStatus.PENDING_APPROVAL,
      },
      userId,
    );
    expect(filtered.data.map((row) => row.id)).toEqual([old.id]);
    expect(await repository.countForUserClass(userId, CapabilityClass.TERMINAL)).toBe(1);
  });

  it('starts an approved invocation once, only for its own device', async () => {
    const deviceId = randomUUID();
    const { id } = await invoke(randomUUID(), {
      deviceId,
      status: CapabilityInvocationStatus.APPROVED,
    });

    expect(await repository.tryStartExecution(id, randomUUID())).toBeNull();
    const started = await repository.tryStartExecution(id, deviceId);
    expect(started?.status).toBe(CapabilityInvocationStatus.EXECUTING);
    expect(started?.startedExecutingAt).toBeInstanceOf(Date);
    expect(await repository.tryStartExecution(id, deviceId)).toBeNull();
  });

  it('expires stale approvals and fails stuck executions, leaving newer ones', async () => {
    const userId = randomUUID();
    const long = new Date('2001-01-01T00:00:00.000Z');
    const stale = await invoke(userId, { expiresAt: long });
    const waiting = await invoke(userId);
    const stuck = await invoke(userId, {
      status: CapabilityInvocationStatus.EXECUTING,
      startedExecutingAt: long,
    });
    const before = new Date('2002-01-01T00:00:00.000Z');

    expect(await repository.expireStale(before)).toBeGreaterThanOrEqual(1);
    expect(await repository.resetStuckExecuting(before)).toBeGreaterThanOrEqual(1);
    expect((await repository.findById(stale.id))?.status).toBe(CapabilityInvocationStatus.EXPIRED);
    expect((await repository.findById(waiting.id))?.status).toBe(
      CapabilityInvocationStatus.PENDING_APPROVAL,
    );
    expect(await repository.findById(stuck.id)).toMatchObject({
      status: CapabilityInvocationStatus.FAILED,
      executionError: 'Capability timed out during execution',
    });
  });

  it('reports a device’s age in whole days, or null for no device', async () => {
    const device = await rows.device(randomUUID(), { createdAt: at(-3.5 * DAY_MS) });

    expect(await repository.deviceAgeDays(device.id)).toBe(3);
    expect(await repository.deviceAgeDays(randomUUID())).toBeNull();
  });
});
