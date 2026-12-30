import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';

const STOP_REASONS: ReadonlySet<string> = new Set(Object.values(DeepJobStopReason));

/** The job's own stop reason; the notice only needs to know it was not the owner's cancel. */
export const stopReasonOf = (stored: string | null): DeepJobStopReason =>
  stored !== null && stored !== DeepJobStopReason.CANCELLED_BY_USER && STOP_REASONS.has(stored)
    ? (stored as DeepJobStopReason)
    : DeepJobStopReason.NO_NEW_QUERIES;

/** What the owner asked of a running job: a cancel wins over a finish. Null = nothing. */
export function ownersEndOf(held: {
  cancelRequested: boolean;
  finishing: boolean;
}): DeepJobStopReason | null {
  if (held.cancelRequested) {
    return DeepJobStopReason.CANCELLED_BY_USER;
  }
  return held.finishing ? DeepJobStopReason.FINISHED_BY_USER : null;
}
