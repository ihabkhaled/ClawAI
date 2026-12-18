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
