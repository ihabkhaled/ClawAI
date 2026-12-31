import { Injectable, Logger } from '@nestjs/common';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import {
  EventPattern,
  UserNotificationKind,
  type UserNotificationRequestedPayload,
} from '@claw/shared-types';

import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { type ResearchJob, ResearchJobStatus } from '../../../generated/prisma';
import {
  DEEP_JOB_NOTICE_KEY_PREFIX,
  DEEP_JOB_NOTICE_LINK,
} from '../constants/deep-job-notice.constants';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';

/**
 * Tells the owner that their job ended, waits for an answer or is about to be deleted (in-app, email and push
 * are auth-service's job). The notice is fixed copy: no topic and no web text travels. A person who
 * cancelled their own job is not told.
 */
@Injectable()
export class DeepJobNoticeService {
  private readonly logger = new Logger(DeepJobNoticeService.name);

  constructor(private readonly rabbit: RabbitMQService) {}

  /** Never throws and is not waited for: a notice that cannot be sent changes nothing. */
  notifyInBackground(job: ResearchJob, status: ResearchJobStatus, reason: DeepJobStopReason): void {
    if (reason === DeepJobStopReason.CANCELLED_BY_USER) {
      return;
    }
    const notification: UserNotificationRequestedPayload = {
      dedupeKey: `${DEEP_JOB_NOTICE_KEY_PREFIX}${job.id}:finished`,
      userId: job.userId,
      kind:
        status === ResearchJobStatus.COMPLETED || status === ResearchJobStatus.COMPLETED_PARTIAL
          ? UserNotificationKind.DEEP_RESEARCH_READY
          : UserNotificationKind.DEEP_RESEARCH_FAILED,
      // The job's own page, so the bell opens that job, not the list.
      link: `${DEEP_JOB_NOTICE_LINK}/${job.id}`,
      params: { jobId: job.id },
    };
    void this.publish(job.id, notification);
  }

  /** A job stopped at its limit and waits: told once per pause, so the deadline does not pass unseen. */
  notifyPausedInBackground(job: ResearchJob): void {
    if (job.status !== ResearchJobStatus.PAUSED_BUDGET || job.pauseId === null) {
      return;
    }
    void this.publish(job.id, {
      dedupeKey: `${DEEP_JOB_NOTICE_KEY_PREFIX}${job.id}:paused:${job.pauseId}`,
      userId: job.userId,
      kind: UserNotificationKind.DEEP_RESEARCH_NEEDS_ANSWER,
      link: `${DEEP_JOB_NOTICE_LINK}/${job.id}`,
      params: { jobId: job.id },
    });
  }

  /** The report is close to its delete date. True only when the notice was handed over, so a lost one is tried again. */
  async notifyExpiring(job: ResearchJob): Promise<boolean> {
    return this.publish(job.id, {
      dedupeKey: `${DEEP_JOB_NOTICE_KEY_PREFIX}${job.id}:expiring`,
      userId: job.userId,
      kind: UserNotificationKind.DEEP_RESEARCH_EXPIRING,
      link: `${DEEP_JOB_NOTICE_LINK}/${job.id}`,
      params: { jobId: job.id },
    });
  }

  private async publish(
    jobId: string,
    notification: UserNotificationRequestedPayload,
  ): Promise<boolean> {
    try {
      await this.rabbit.publishConfirmed(EventPattern.USER_NOTIFICATION_REQUESTED, notification);
      return true;
    } catch (error) {
      this.logger.warn(`research.deep notice not sent job=${jobId}: ${describeErrorForLog(error)}`);
      return false;
    }
  }
}
