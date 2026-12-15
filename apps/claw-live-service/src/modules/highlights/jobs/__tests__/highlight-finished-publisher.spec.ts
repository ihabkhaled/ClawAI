import { describe, expect, it, vi } from 'vitest';

import { HighlightFinishedDeliveryService } from '../services/highlight-finished-delivery.service';
import { HighlightFinishedPublisherService } from '../services/highlight-finished-publisher.service';
import type { HighlightPendingFinishedJob } from '../types/highlight-outbox.types';

vi.mock('../../../../common/utilities/live-role.utility', () => ({
  currentRoleRunsHighlightPublishing: () => false,
}));

const NOW = new Date('2026-11-29T12:00:00Z');

function job(overrides: Partial<HighlightPendingFinishedJob> = {}): HighlightPendingFinishedJob {
  return {
    id: 'job1',
    userId: 'u1',
    status: 'COMPLETED_PARTIAL',
    clipCount: 5,
    autoUpload: true,
    startedAt: new Date('2026-11-29T11:00:00Z'),
    finishedAt: NOW,
    finishedEventPendingAt: NOW,
    clipsExpireAt: new Date('2026-11-29T14:00:00Z'),
    resultsWipedAt: null,
    clips: [{ status: 'READY' }, { status: 'READY' }, { status: 'FAILED' }],
    failureCode: null,
    failureReasons: null,
    planSlug: 'pro',
    ...overrides,
  } as HighlightPendingFinishedJob;
}

function delivery() {
  const rabbit = { publishConfirmed: vi.fn().mockResolvedValue(undefined) };
  const publications = { enqueueForJob: vi.fn().mockResolvedValue(2) };
  const service = new HighlightFinishedDeliveryService(rabbit as never, publications as never);
  const published = (pattern: string): unknown =>
    rabbit.publishConfirmed.mock.calls.find((call) => call[0] === pattern)?.[1];
  return { rabbit, publications, service, published };
}

describe('HighlightFinishedDeliveryService', () => {
  it('sends ids and counts only, a counts-only notification and queues the uploads', async () => {
    const { service, publications, published } = delivery();
    await expect(service.deliver(job(), NOW)).resolves.toBe(true);
    expect(published('highlight.job_finished')).toEqual({
      jobId: 'job1',
      userId: 'u1',
      status: 'COMPLETED_PARTIAL',
      clipsRequested: 5,
      clipsReady: 2,
      clipsFailed: 1,
      startedAt: '2026-11-29T11:00:00.000Z',
      finishedAt: NOW.toISOString(),
      timestamp: NOW.toISOString(),
    });
    expect(published('user.notification_requested')).toEqual({
      dedupeKey: 'hl:job1:finished',
      userId: 'u1',
      kind: 'HIGHLIGHTS_READY',
      link: '/highlights/job1',
      // ADR-249: the "ready" notice states until when the results can be downloaded.
      params: { readyCount: '2', availableUntil: '2026-11-29T14:00:00.000Z' },
    });
    expect(publications.enqueueForJob).toHaveBeenCalledWith('job1');
  });

  it('announces no "ready" and queues no upload once the download time is over', async () => {
    const { service, publications, published } = delivery();
    const late = new Date('2026-11-29T14:00:00Z');
    await expect(service.deliver(job(), late)).resolves.toBe(true);
    expect(published('highlight.job_finished')).toBeDefined();
    expect(published('user.notification_requested')).toBeUndefined();
    expect(publications.enqueueForJob).not.toHaveBeenCalled();
  });

  it('sends HIGHLIGHTS_FAILED only for FAILED, with no upload', async () => {
    const { service, publications, published } = delivery();
    await service.deliver(job({ status: 'FAILED', clips: [] }), NOW);
    expect(published('user.notification_requested')).toMatchObject({
      kind: 'HIGHLIGHTS_FAILED',
      params: { readyCount: '0' },
    });
    expect(publications.enqueueForJob).not.toHaveBeenCalled();
  });

  it('sends the event but no notification for a cancel', async () => {
    const { service, publications, published } = delivery();
    await service.deliver(job({ status: 'CANCELLED' }), NOW);
    expect(published('highlight.job_finished')).toBeDefined();
    expect(published('user.notification_requested')).toBeUndefined();
    expect(publications.enqueueForJob).not.toHaveBeenCalled();
  });

  it('tries every step when one fails, and reports the delivery as incomplete', async () => {
    const { service, rabbit, publications } = delivery();
    publications.enqueueForJob.mockRejectedValue(new Error('down'));
    await expect(service.deliver(job(), NOW)).resolves.toBe(false);
    expect(rabbit.publishConfirmed).toHaveBeenCalledTimes(2);
  });

  describe('highlight.job_failed (a ticket for the team)', () => {
    const reasons = [
      {
        stage: 'JUDGE',
        code: 'HIGHLIGHT_MODEL_REPLY_CUT_OFF',
        side: 'SYSTEM',
        provider: 'GEMINI',
        model: 'gemini-2.5-flash',
        count: 2,
      },
    ];

    it('sends one for a SYSTEM-side failure, with codes and pick names only', async () => {
      const { service, published } = delivery();
      await service.deliver(
        job({
          status: 'FAILED',
          clips: [],
          failureCode: 'HIGHLIGHT_MODEL_QUORUM',
          failureReasons: reasons,
        }),
        NOW,
      );
      expect(published('highlight.job_failed')).toEqual({
        jobId: 'job1',
        userId: 'u1',
        failureCode: 'HIGHLIGHT_MODEL_QUORUM',
        side: 'SYSTEM',
        stage: 'JUDGE',
        planSlug: 'pro',
        failureReasons: reasons,
        failedAt: NOW.toISOString(),
      });
    });

    it('sends none for a USER-side failure', async () => {
      const { service, published } = delivery();
      await service.deliver(
        job({ status: 'FAILED', clips: [], failureCode: 'HIGHLIGHT_SOURCE_TOO_LONG' }),
        NOW,
      );
      expect(published('highlight.job_failed')).toBeUndefined();
    });

    it('sends none for a job that did not fail', async () => {
      const { service, published } = delivery();
      await service.deliver(
        job({ status: 'CANCELLED', failureCode: 'HIGHLIGHT_MODEL_QUORUM' }),
        NOW,
      );
      expect(published('highlight.job_failed')).toBeUndefined();
    });

    it('swallows a publish failure: the other steps still run and the delivery is retried', async () => {
      const { service, rabbit } = delivery();
      rabbit.publishConfirmed.mockImplementation(async (pattern: string) => {
        if (pattern === 'highlight.job_failed') throw new Error('broker down');
      });
      await expect(
        service.deliver(
          job({ status: 'FAILED', clips: [], failureCode: 'HIGHLIGHT_MODEL_QUORUM' }),
          NOW,
        ),
      ).resolves.toBe(false);
      expect(rabbit.publishConfirmed).toHaveBeenCalledTimes(3);
    });

    it('ignores a stored value that is not a list (the schema also caps it at 24)', async () => {
      const { service, published } = delivery();
      await service.deliver(
        job({ status: 'FAILED', clips: [], failureCode: 'X', failureReasons: 'garbage' }),
        NOW,
      );
      expect(published('highlight.job_failed')).toMatchObject({ failureReasons: [], stage: null });
    });
  });

  it('delivers without a publication package', async () => {
    const rabbit = { publishConfirmed: vi.fn().mockResolvedValue(undefined) };
    const service = new HighlightFinishedDeliveryService(rabbit as never);
    await expect(service.deliver(job(), NOW)).resolves.toBe(true);
  });
});

describe('HighlightFinishedPublisherService', () => {
  function build(delivered: boolean, pending = job(), lock: string | null = 'OK') {
    const outbox = {
      findDue: vi.fn().mockResolvedValue([pending]),
      moveMarker: vi.fn().mockResolvedValue(undefined),
    };
    const sender = { deliver: vi.fn().mockResolvedValue(delivered) };
    const redis = { set: vi.fn().mockResolvedValue(lock), eval: vi.fn().mockResolvedValue(1) };
    const publisher = new HighlightFinishedPublisherService(
      outbox as never,
      sender as never,
      redis as never,
    );
    return { outbox, sender, redis, publisher };
  }

  it('clears the marker it read once everything was accepted', async () => {
    const { publisher, outbox, redis } = build(true);
    await expect(publisher.tick(NOW)).resolves.toBe(1);
    expect(outbox.moveMarker).toHaveBeenCalledWith('job1', NOW, null);
    expect(redis.eval).toHaveBeenCalled();
  });

  it('keeps a failed delivery pending, at the back of the queue', async () => {
    const { publisher, outbox } = build(false);
    await publisher.tick(NOW);
    expect(outbox.moveMarker).toHaveBeenCalledWith('job1', NOW, new Date(NOW.getTime() + 60_000));
  });

  it('gives up a delivery that failed for more than a day', async () => {
    const old = new Date(NOW.getTime() - 25 * 3_600_000);
    const { publisher, outbox } = build(false, job({ finishedAt: old }));
    await publisher.tick(NOW);
    expect(outbox.moveMarker).toHaveBeenCalledWith('job1', NOW, null);
  });

  it('does nothing without the lock, and survives a database failure', async () => {
    const locked = build(true, job(), null);
    await expect(locked.publisher.tick(NOW)).resolves.toBe(0);
    expect(locked.outbox.findDue).not.toHaveBeenCalled();
    const broken = build(true);
    broken.outbox.findDue.mockRejectedValue(new Error('db'));
    await expect(broken.publisher.tick(NOW)).resolves.toBe(0);
    expect(broken.redis.eval).toHaveBeenCalled();
  });

  it('starts no timer in a role that does not publish', () => {
    const { publisher } = build(true);
    const interval = vi.spyOn(globalThis, 'setInterval');
    publisher.onModuleInit();
    publisher.onModuleDestroy();
    expect(interval).not.toHaveBeenCalled();
    interval.mockRestore();
  });
});
