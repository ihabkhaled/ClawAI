import { DEEP_JOB_REPORT_STALE_MS } from '../constants/deep-job-report.constants';
import { DeepJobReportStatus } from '../enums/deep-job-report-status.enum';
import { storedReportSchema } from '../schemas/deep-job-report.schema';
import type { DeepJobReport } from '../types/deep-research.types';

/** The job's stored report; null when none was started. One a dead process left reads as unavailable. */
export function storedReportOf(
  stored: unknown,
  finishedAt: Date | null,
  now: Date,
): DeepJobReport | null {
  const parsed = storedReportSchema.safeParse(stored);
  if (!parsed.success) {
    return null;
  }
  const stale =
    parsed.data.status === DeepJobReportStatus.WRITING &&
    finishedAt !== null &&
    now.getTime() - finishedAt.getTime() > DEEP_JOB_REPORT_STALE_MS;
  return stale ? { status: DeepJobReportStatus.UNAVAILABLE } : parsed.data;
}
