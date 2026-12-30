import { HttpStatus } from '@nestjs/common';

import { BusinessException } from '../../../common/errors/business.exception';
import { EntityNotFoundException } from '../../../common/errors/entity-not-found.exception';
import {
  DEEP_JOB_NOT_READY_CODE,
  DEEP_JOB_NOT_READY_MESSAGE_KEY,
} from '../../deep-research/constants/deep-research.constants';
import { FINISHED_JOB_STATUSES } from '../../deep-research/utilities/deep-job-queries.utility';
import type { ResearchJobRepository } from '../../deep-research/repositories/research-job.repository';
import type { ResearchJob } from '../../../generated/prisma';

/** The owner's finished job with a written report. Anyone else's, unknown or removed is a 404. */
export async function ownedReportJob(
  jobs: ResearchJobRepository,
  userId: string,
  id: string,
): Promise<ResearchJob & { reportMarkdown: string }> {
  const job = await jobs.findOwned(id, userId);
  if (job === null) {
    throw new EntityNotFoundException('ResearchJob', id);
  }
  const { reportMarkdown } = job;
  if (
    reportMarkdown === null ||
    reportMarkdown === '' ||
    !FINISHED_JOB_STATUSES.includes(job.status)
  ) {
    throw new BusinessException(
      DEEP_JOB_NOT_READY_MESSAGE_KEY,
      DEEP_JOB_NOT_READY_CODE,
      HttpStatus.CONFLICT,
    );
  }
  return { ...job, reportMarkdown };
}
