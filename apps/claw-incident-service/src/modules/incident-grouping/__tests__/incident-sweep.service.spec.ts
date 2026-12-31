import { IncidentMetric } from '../../incidents/enums/incident-metric.enum';
import { createLoadedSettingsReader } from '../../tunable-settings/__tests__/support/settings-reader.helper';
import { incidentSettingsRegistry } from '../../tunable-settings/settings/incident.settings';
import {
  INCIDENT_SWEEP_TICK_MS,
  MS_PER_DAY,
  MS_PER_MINUTE,
} from '../constants/incident-sweep.constants';
import { IncidentRetentionRepository } from '../repositories/incident-retention.repository';
import { IncidentSweepLockRepository } from '../repositories/incident-sweep-lock.repository';
import { IncidentSweepService } from '../services/incident-sweep.service';
import { eventId } from './support/in-memory-grouping-prisma.helper';
import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const NOW = new Date('2026-12-23T10:00:00.000Z');
/** The registry default of `incident.sweepBatchSize`. */
const TAKE = 500;
const { settings: registered } = incidentSettingsRegistry;
const MAX_STEPS = registered.sweepMaxSteps.default;
const RUN_BUDGET_MS = registered.sweepRunBudgetSeconds.default * 1000;
const LOCK_SECONDS = registered.sweepLockSeconds.default;

async function build() {
  const retention = {
    deleteExpiredEvents: vi.fn().mockResolvedValue(0),
    deleteOldCounters: vi.fn().mockResolvedValue(0),
    deleteOldIncidents: vi.fn().mockResolvedValue(0),
    deleteInactiveKeys: vi.fn().mockResolvedValue(0),
    findUngrouped: vi.fn().mockResolvedValue([]),
  };
  const lock = {
    acquire: vi.fn().mockResolvedValue(true),
    release: vi.fn().mockResolvedValue(true),
  };
  const config = { isOn: vi.fn().mockResolvedValue(true) };
  const queue = { announceStored: vi.fn().mockResolvedValue(undefined) };
  const metrics = { increment: vi.fn() };
  const service = new IncidentSweepService(
    retention as never,
    lock as never,
    await createLoadedSettingsReader(),
    config as never,
    queue,
    metrics,
  );
  return { retention, lock, config, queue, metrics, service };
}

describe('IncidentSweepService', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('purges in batches until one comes back short, and counts what went', async () => {
    const { service, retention, metrics } = await build();
    retention.deleteExpiredEvents.mockResolvedValueOnce(TAKE).mockResolvedValueOnce(3);

    await expect(service.runLocked()).resolves.toMatchObject({ purgedEvents: TAKE + 3 });

    expect(retention.deleteExpiredEvents).toHaveBeenCalledTimes(2);
    expect(retention.deleteExpiredEvents).toHaveBeenCalledWith(NOW, TAKE);
    expect(metrics.increment).toHaveBeenCalledWith(IncidentMetric.EVENTS_PURGED, TAKE + 3);
  });

  it('keeps the counts longer than the events: 400 days by default', async () => {
    const { service, retention } = await build();
    await service.runLocked();
    const before = new Date(NOW.getTime() - 400 * MS_PER_DAY);
    expect(retention.deleteOldCounters).toHaveBeenCalledWith(before, TAKE);
    expect(retention.deleteOldIncidents).toHaveBeenCalledWith(before, TAKE);
  });

  it('is a no-op the second time', async () => {
    const { service, retention, metrics } = await build();
    retention.deleteExpiredEvents.mockResolvedValueOnce(2);
    await service.runLocked();
    metrics.increment.mockClear();
    await expect(service.runLocked()).resolves.toEqual({
      purgedEvents: 0,
      purgedCounters: 0,
      purgedIncidents: 0,
      purgedKeys: 0,
      requeuedEvents: 0,
    });
    expect(metrics.increment).not.toHaveBeenCalled();
  });

  it('stops at the step cap when the backlog never ends', async () => {
    const { service, retention } = await build();
    retention.deleteExpiredEvents.mockResolvedValue(TAKE);
    await service.runLocked();
    expect(retention.deleteExpiredEvents).toHaveBeenCalledTimes(MAX_STEPS);
  });

  it('starts no new step once its time is up, well inside the lock time', async () => {
    const { service, retention } = await build();
    retention.deleteExpiredEvents.mockImplementation(async () => {
      vi.setSystemTime(Date.now() + RUN_BUDGET_MS / 2);
      return TAKE;
    });
    await service.runLocked();
    expect(retention.deleteExpiredEvents).toHaveBeenCalledTimes(2);
    expect(retention.deleteOldCounters).not.toHaveBeenCalled();
    expect(RUN_BUDGET_MS).toBeLessThan(LOCK_SECONDS * 1000);
  });

  it('takes the lock for the configured number of seconds', async () => {
    const { service, lock } = await build();
    await service.runLocked();
    expect(lock.acquire).toHaveBeenCalledWith(expect.any(String), LOCK_SECONDS);
  });

  it('deletes replaced and revoked keys after their own retention (90 days by default)', async () => {
    const { service, retention, metrics } = await build();
    retention.deleteInactiveKeys.mockResolvedValueOnce(4);
    await expect(service.runLocked()).resolves.toMatchObject({ purgedKeys: 4 });
    const before = new Date(NOW.getTime() - 90 * MS_PER_DAY);
    expect(retention.deleteInactiveKeys).toHaveBeenCalledWith(before, TAKE);
    expect(metrics.increment).not.toHaveBeenCalledWith(IncidentMetric.EVENTS_PURGED, 4);
  });

  it('does nothing while another replica holds the lock', async () => {
    const { service, lock, retention } = await build();
    lock.acquire.mockResolvedValue(false);
    await expect(service.runLocked()).resolves.toBeNull();
    expect(retention.deleteExpiredEvents).not.toHaveBeenCalled();
    expect(lock.release).not.toHaveBeenCalled();
  });

  it('gives the lock back with its own token, also after a failure', async () => {
    const { service, lock, retention } = await build();
    retention.deleteExpiredEvents.mockRejectedValue(new Error('database gone'));
    await expect(service.runLocked()).rejects.toThrow('database gone');
    expect(lock.release).toHaveBeenCalledWith(lock.acquire.mock.calls[0]?.[0]);
  });

  it('queues again what was never grouped, page after page', async () => {
    const { service, retention, queue } = await build();
    const page = Array.from({ length: TAKE }, (_, index) => ({
      eventId: eventId(index),
      receivedAt: NOW,
    }));
    const last = { eventId: eventId(TAKE), receivedAt: NOW };
    retention.findUngrouped.mockResolvedValueOnce(page).mockResolvedValueOnce([last]);

    await expect(service.runLocked()).resolves.toMatchObject({ requeuedEvents: TAKE + 1 });

    const before = new Date(NOW.getTime() - 10 * MS_PER_MINUTE);
    expect(retention.findUngrouped).toHaveBeenNthCalledWith(1, before, null, TAKE);
    expect(retention.findUngrouped).toHaveBeenNthCalledWith(2, before, page.at(-1), TAKE);
    expect(queue.announceStored).toHaveBeenLastCalledWith([last.eventId]);
  });

  it('still purges, but queues nothing, while grouping is OFF', async () => {
    const { service, config, retention, queue } = await build();
    config.isOn.mockResolvedValue(false);
    await service.runLocked();
    expect(retention.deleteExpiredEvents).toHaveBeenCalled();
    expect(retention.findUngrouped).not.toHaveBeenCalled();
    expect(queue.announceStored).not.toHaveBeenCalled();
  });

  it('runs on the first tick, then once per configured hour, and stops with the module', async () => {
    const { service, lock } = await build();
    service.onModuleInit();
    await vi.advanceTimersByTimeAsync(INCIDENT_SWEEP_TICK_MS);
    expect(lock.acquire).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(59 * MS_PER_MINUTE);
    expect(lock.acquire).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(MS_PER_MINUTE);
    expect(lock.acquire).toHaveBeenCalledTimes(2);
    service.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(180 * MS_PER_MINUTE);
    expect(lock.acquire).toHaveBeenCalledTimes(2);
  });

  it('skips the run when Redis is down and tries again on the next tick', async () => {
    const { service, lock, retention } = await build();
    lock.acquire.mockRejectedValueOnce(new Error('redis down'));
    await expect(service.tick()).resolves.toBeUndefined();
    expect(retention.deleteExpiredEvents).not.toHaveBeenCalled();
    await service.tick();
    expect(retention.deleteExpiredEvents).toHaveBeenCalledTimes(1);
  });
});

describe('IncidentSweepLockRepository', () => {
  it('releases only by token', async () => {
    const redis = {
      setNxEx: vi.fn().mockResolvedValue(true),
      evalScript: vi.fn().mockResolvedValueOnce(1).mockResolvedValueOnce(0),
    };
    const lock = new IncidentSweepLockRepository(redis as never);
    await expect(lock.acquire('mine', LOCK_SECONDS)).resolves.toBe(true);
    await expect(lock.release('mine')).resolves.toBe(true);
    await expect(lock.release('someone-else')).resolves.toBe(false);
    expect(redis.evalScript.mock.calls[1]?.[2]).toEqual(['someone-else']);
  });
});

describe('IncidentRetentionRepository', () => {
  it('deletes only the expired ids it just read, and checks the expiry again', async () => {
    const incidentEvent = {
      findMany: vi.fn().mockResolvedValue([{ eventId: eventId(1) }]),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    };
    const repository = new IncidentRetentionRepository(prismaDouble({ incidentEvent }));
    await expect(repository.deleteExpiredEvents(NOW, 10)).resolves.toBe(1);
    expect(incidentEvent.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 10 }));
    expect(incidentEvent.deleteMany).toHaveBeenCalledWith({
      where: { eventId: { in: [eventId(1)] }, expiresAt: { lte: NOW } },
    });
  });

  it('deletes nothing when nothing expired', async () => {
    const incidentEvent = { findMany: vi.fn().mockResolvedValue([]), deleteMany: vi.fn() };
    const repository = new IncidentRetentionRepository(prismaDouble({ incidentEvent }));
    await expect(repository.deleteExpiredEvents(NOW, 10)).resolves.toBe(0);
    expect(incidentEvent.deleteMany).not.toHaveBeenCalled();
  });
});
