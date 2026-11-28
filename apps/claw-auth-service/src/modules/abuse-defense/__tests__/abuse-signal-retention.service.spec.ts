import { vi } from 'vitest';

import {
  ABUSE_RETENTION_BATCH_SIZE,
  ABUSE_RETENTION_LOCK_KEY,
  ABUSE_RETENTION_LOCK_TTL_SECONDS,
  ABUSE_RETENTION_MAX_BATCHES,
  MS_PER_DAY,
} from '../constants/abuse-defense.constants';
import { AbuseSignalRetentionService } from '../services/abuse-signal-retention.service';

const NOW = new Date('2026-11-28T10:00:00.000Z');

describe('AbuseSignalRetentionService', () => {
  const redis = { acquireLock: vi.fn(), releaseLock: vi.fn() };
  const settings = { signalRetentionDays: vi.fn() };
  const signals = { deleteOlderThan: vi.fn() };
  const build = (): AbuseSignalRetentionService =>
    new AbuseSignalRetentionService(redis as never, settings as never, signals as never);

  beforeEach(() => {
    vi.resetAllMocks();
    redis.acquireLock.mockResolvedValue(true);
    redis.releaseLock.mockResolvedValue(true);
    settings.signalRetentionDays.mockResolvedValue(90);
    signals.deleteOlderThan.mockResolvedValue(0);
  });

  describe('sweep', () => {
    it('deletes only what is older than the retention window', async () => {
      signals.deleteOlderThan.mockResolvedValueOnce(12);

      await expect(build().sweep(NOW)).resolves.toBe(12);

      expect(signals.deleteOlderThan).toHaveBeenCalledWith(
        new Date(NOW.getTime() - 90 * MS_PER_DAY),
        ABUSE_RETENTION_BATCH_SIZE,
      );
    });

    it('follows the setting: 30 days reaches further than 90', async () => {
      settings.signalRetentionDays.mockResolvedValue(30);
      await build().sweep(NOW);
      expect(signals.deleteOlderThan).toHaveBeenCalledWith(
        new Date('2026-10-29T10:00:00.000Z'),
        ABUSE_RETENTION_BATCH_SIZE,
      );
    });

    it('0 days keeps everything: it never touches the table', async () => {
      settings.signalRetentionDays.mockResolvedValue(0);
      await expect(build().sweep(NOW)).resolves.toBe(0);
      expect(signals.deleteOlderThan).not.toHaveBeenCalled();
    });

    it('stops after the first short batch (nothing more is waiting)', async () => {
      signals.deleteOlderThan.mockResolvedValueOnce(ABUSE_RETENTION_BATCH_SIZE);
      signals.deleteOlderThan.mockResolvedValueOnce(7);
      await expect(build().sweep(NOW)).resolves.toBe(ABUSE_RETENTION_BATCH_SIZE + 7);
      expect(signals.deleteOlderThan).toHaveBeenCalledTimes(2);
    });

    it('is bounded: a backlog bigger than one run takes the maximum batches and stops', async () => {
      signals.deleteOlderThan.mockResolvedValue(ABUSE_RETENTION_BATCH_SIZE);
      await expect(build().sweep(NOW)).resolves.toBe(
        ABUSE_RETENTION_BATCH_SIZE * ABUSE_RETENTION_MAX_BATCHES,
      );
      expect(signals.deleteOlderThan).toHaveBeenCalledTimes(ABUSE_RETENTION_MAX_BATCHES);
    });

    it('is idempotent: a second pass over nothing deletes nothing', async () => {
      const service = build();
      await service.sweep(NOW);
      await expect(service.sweep(NOW)).resolves.toBe(0);
    });
  });

  describe('run', () => {
    it('takes the lock with an owner token, sweeps, then releases the same token', async () => {
      await build().run();

      expect(redis.acquireLock).toHaveBeenCalledWith(
        ABUSE_RETENTION_LOCK_KEY,
        expect.any(String),
        ABUSE_RETENTION_LOCK_TTL_SECONDS,
      );
      expect(signals.deleteOlderThan).toHaveBeenCalledTimes(1);
      const token = redis.acquireLock.mock.calls[0]?.[1];
      expect(redis.releaseLock).toHaveBeenCalledWith(ABUSE_RETENTION_LOCK_KEY, token);
    });

    it('does nothing when another replica holds the lock', async () => {
      redis.acquireLock.mockResolvedValue(false);
      await build().run();
      expect(settings.signalRetentionDays).not.toHaveBeenCalled();
      expect(signals.deleteOlderThan).not.toHaveBeenCalled();
      expect(redis.releaseLock).not.toHaveBeenCalled();
    });

    it('skips the run, and never runs unlocked, when Redis is down', async () => {
      redis.acquireLock.mockRejectedValue(new Error('redis down'));
      await expect(build().run()).resolves.toBeUndefined();
      expect(signals.deleteOlderThan).not.toHaveBeenCalled();
      expect(redis.releaseLock).not.toHaveBeenCalled();
    });

    it('releases the lock even when the pass throws, and does not throw itself', async () => {
      signals.deleteOlderThan.mockRejectedValue(new Error('db down'));
      await expect(build().run()).resolves.toBeUndefined();
      expect(redis.releaseLock).toHaveBeenCalledTimes(1);
    });

    it('a failed lock release cannot throw out of the job', async () => {
      redis.releaseLock.mockRejectedValue(new Error('redis went away'));
      await expect(build().run()).resolves.toBeUndefined();
    });

    it('with retention off it holds the lock briefly but deletes nothing', async () => {
      settings.signalRetentionDays.mockResolvedValue(0);
      await build().run();
      expect(signals.deleteOlderThan).not.toHaveBeenCalled();
      expect(redis.releaseLock).toHaveBeenCalledTimes(1);
    });
  });
});
