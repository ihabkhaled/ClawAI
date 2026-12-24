import { type CuratedRecord } from '../types/curation.types';
import {
  PlatformPublishOutcome,
  type PlatformPublishResult,
  type PlatformPublishRow,
} from '../types/platform-publish.types';

/** When a platform was last tried (0: never), for the order of a run. */
export function triedAt(record: CuratedRecord): number {
  return record.health.checkedAt?.getTime() ?? 0;
}

/** The totals of one run, counted from its rows. */
export function summarizePublishRun(
  rows: PlatformPublishRow[],
  run: { dryRun: boolean; checked: number; ready: number },
): PlatformPublishResult {
  const count = (...outcomes: PlatformPublishOutcome[]): number =>
    rows.filter((row) => outcomes.includes(row.outcome)).length;
  return {
    dryRun: run.dryRun,
    checked: run.checked,
    published: count(PlatformPublishOutcome.PUBLISHED),
    signInOnly: count(PlatformPublishOutcome.PUBLISHED_SIGN_IN_ONLY),
    notReady: count(PlatformPublishOutcome.NEEDS_ADMIN_APP),
    failed: count(
      PlatformPublishOutcome.PROBE_FAILED,
      PlatformPublishOutcome.BLOCKED,
      PlatformPublishOutcome.NO_TOOLS,
    ),
    remaining: Math.max(run.ready - run.checked, 0),
    rows,
  };
}
