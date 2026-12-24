import { FileErrorCode, type FileJob } from '@claw/shared-types';

import { refuse } from '../video/utilities/video-refusal.utility';
import type { JobClock } from './assemble.types';

export function jobClock(job: FileJob, startedAt: number = Date.now()): JobClock {
  return () => {
    const left = job.limits.timeoutMs - (Date.now() - startedAt);
    if (left <= 0) {
      refuse(FileErrorCode.TIMEOUT);
    }
    return { ...job, limits: { ...job.limits, timeoutMs: left } };
  };
}
