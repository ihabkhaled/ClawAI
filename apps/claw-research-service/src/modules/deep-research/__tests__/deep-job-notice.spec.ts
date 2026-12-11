import { EventPattern, UserNotificationKind } from '@claw/shared-types';
import { describe, expect, it, vi } from 'vitest';

import { ResearchJobStatus } from '../../../generated/prisma';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { DeepJobNoticeService } from '../services/deep-job-notice.service';
import { makeHarness, makeJob } from './deep-research-harness';

const setup = (publishConfirmed = vi.fn(async () => {})) => ({
  publishConfirmed,
  notices: new DeepJobNoticeService({ publishConfirmed } as never),
});

describe('DeepJobNoticeService', () => {
  it('tells the owner a job finished, with no topic or web text', () => {
    const { notices, publishConfirmed } = setup();

    notices.notifyInBackground(makeJob(), ResearchJobStatus.COMPLETED, DeepJobStopReason.QUERY_CAP);

    expect(publishConfirmed).toHaveBeenCalledWith(EventPattern.USER_NOTIFICATION_REQUESTED, {
      dedupeKey: 'deep:job-1:finished',
      userId: makeJob().userId,
      kind: UserNotificationKind.DEEP_RESEARCH_READY,
      link: '/deep-research',
      params: {},
    });
  });

  it.each([
    [ResearchJobStatus.FAILED, DeepJobStopReason.INTERNAL_ERROR],
    [ResearchJobStatus.CANCELLED, DeepJobStopReason.FEATURE_SWITCHED_OFF],
  ])('tells the owner a job that ended %s did not finish', (status, reason) => {
    const { notices, publishConfirmed } = setup();

    notices.notifyInBackground(makeJob(), status, reason);

    expect(publishConfirmed).toHaveBeenCalledWith(
      EventPattern.USER_NOTIFICATION_REQUESTED,
      expect.objectContaining({ kind: UserNotificationKind.DEEP_RESEARCH_FAILED }),
    );
  });

  it('says nothing about a job the owner cancelled', () => {
    const { notices, publishConfirmed } = setup();

    notices.notifyInBackground(
      makeJob(),
      ResearchJobStatus.CANCELLED,
      DeepJobStopReason.CANCELLED_BY_USER,
    );

    expect(publishConfirmed).not.toHaveBeenCalled();
  });

  it('never throws when the broker does not accept it', async () => {
    const { notices } = setup(vi.fn(async () => Promise.reject(new Error('broker down'))));

    expect(() =>
      notices.notifyInBackground(
        makeJob(),
        ResearchJobStatus.COMPLETED,
        DeepJobStopReason.QUERY_CAP,
      ),
    ).not.toThrow();
    await Promise.resolve();
  });
});

describe('finishing a job', () => {
  it('asks for one notice, and none from a worker that lost the job', async () => {
    const harness = makeHarness();
    harness.store.add(makeJob({ status: ResearchJobStatus.RUNNING, leaseToken: 'mine' }));

    await harness.finalizer.finalize(harness.store.job(), 'stale', DeepJobStopReason.QUERY_CAP);
    expect(harness.notify).not.toHaveBeenCalled();

    await harness.finalizer.finalize(harness.store.job(), 'mine', DeepJobStopReason.QUERY_CAP);
    expect(harness.notify).toHaveBeenCalledTimes(1);
  });
});
