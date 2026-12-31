import { EventPattern, UserNotificationKind } from '@claw/shared-types';
import { describe, expect, it, vi } from 'vitest';

import { ResearchJobStatus } from '../../../generated/prisma';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { DeepJobNoticeService } from '../services/deep-job-notice.service';
import { makeJob } from './deep-research-harness';

describe('the ready notice', () => {
  const setup = () => {
    const rabbit = { publishConfirmed: vi.fn(async () => {}) };
    return { rabbit, service: new DeepJobNoticeService(rabbit as never) };
  };

  // fin-live-jobs: the notice linked to the list with no params, so the bell could not open the job.
  it('carries the job id, in the link and in the params', async () => {
    const { rabbit, service } = setup();
    service.notifyInBackground(
      makeJob({ id: 'job1', userId: 'u1' }),
      ResearchJobStatus.COMPLETED,
      DeepJobStopReason.QUERY_CAP,
    );
    await vi.waitFor(() => expect(rabbit.publishConfirmed).toHaveBeenCalled());
    expect(rabbit.publishConfirmed).toHaveBeenCalledWith(
      EventPattern.USER_NOTIFICATION_REQUESTED,
      expect.objectContaining({
        kind: UserNotificationKind.DEEP_RESEARCH_READY,
        link: '/deep-research/job1',
        params: { jobId: 'job1' },
      }),
    );
  });

  it('says nothing to a person who cancelled their own job', () => {
    const { rabbit, service } = setup();
    service.notifyInBackground(
      makeJob(),
      ResearchJobStatus.CANCELLED,
      DeepJobStopReason.CANCELLED_BY_USER,
    );
    expect(rabbit.publishConfirmed).not.toHaveBeenCalled();
  });
});

describe('the waiting notice', () => {
  const setup = () => {
    const rabbit = { publishConfirmed: vi.fn(async () => {}) };
    return { rabbit, service: new DeepJobNoticeService(rabbit as never) };
  };

  it('is one per pause and opens the job', async () => {
    const { rabbit, service } = setup();
    const job = makeJob({
      id: 'job1',
      userId: 'u1',
      status: ResearchJobStatus.PAUSED_BUDGET,
      pauseId: 'p1',
    });
    service.notifyPausedInBackground(job);
    await vi.waitFor(() => expect(rabbit.publishConfirmed).toHaveBeenCalled());
    expect(rabbit.publishConfirmed).toHaveBeenCalledWith(
      EventPattern.USER_NOTIFICATION_REQUESTED,
      expect.objectContaining({
        dedupeKey: expect.stringContaining('job1:paused:p1'),
        userId: 'u1',
        kind: UserNotificationKind.DEEP_RESEARCH_NEEDS_ANSWER,
        link: '/deep-research/job1',
      }),
    );
  });

  it('says nothing for a job that does not wait for money', () => {
    const { rabbit, service } = setup();
    service.notifyPausedInBackground(makeJob({ status: ResearchJobStatus.RUNNING }));
    expect(rabbit.publishConfirmed).not.toHaveBeenCalled();
  });
});

describe('the notice before a report is deleted', () => {
  const job = makeJob({ id: 'job1', userId: 'u1', topic: 'a private topic' });

  it('is one per job, opens it and carries no topic', async () => {
    const rabbit = { publishConfirmed: vi.fn(async () => {}) };
    await expect(new DeepJobNoticeService(rabbit as never).notifyExpiring(job)).resolves.toBe(true);
    expect(rabbit.publishConfirmed).toHaveBeenCalledWith(
      EventPattern.USER_NOTIFICATION_REQUESTED,
      expect.objectContaining({
        dedupeKey: expect.stringMatching(/job1:expiring$/),
        kind: UserNotificationKind.DEEP_RESEARCH_EXPIRING,
        link: '/deep-research/job1',
        params: { jobId: 'job1' },
      }),
    );
    expect(JSON.stringify(rabbit.publishConfirmed.mock.calls)).not.toContain('private topic');
  });

  it('says it was not sent when the broker refused it', async () => {
    const rabbit = { publishConfirmed: vi.fn(async () => Promise.reject(new Error('down'))) };
    await expect(new DeepJobNoticeService(rabbit as never).notifyExpiring(job)).resolves.toBe(
      false,
    );
  });
});
