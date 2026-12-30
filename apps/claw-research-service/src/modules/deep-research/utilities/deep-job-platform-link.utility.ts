import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { PlatformContentStatus } from '../../platform-content/enums/platform-content-status.enum';
import { DeepJobReadFailure } from '../enums/deep-job-read-failure.enum';
import { PlatformContentProvenance } from '../../platform-content/enums/platform-content-provenance.enum';
import { hasPageText, platformRecordPage } from './platform-record-page.utility';
import type { PlatformContentService } from '../../platform-content/services/platform-content.service';
import type { DeepJobReadOutcome } from '../types/deep-discovery.types';

export type PlatformLinkRead = {
  /** `null` = the link is not a platform link (or the platform switch is off): read it as a plain page. */
  outcome: DeepJobReadOutcome | null;
  /** What paid vendor reads of this link cost, OK or not; 0 when none. */
  costMicroUsd: number;
  /** True when the read threw: nobody knows whether a vendor will bill it. */
  unanswered?: boolean;
};

export type PlatformLinkAsk = {
  userId: string;
  jobId: string;
  /** Money the job has left under its cap right now; null = no cap. */
  budgetMicroUsd: number | null;
};

const PLAIN: PlatformLinkRead = { outcome: null, costMicroUsd: 0 };

/**
 * One source link read through the platform service (free readers first, then the owner-approved paid read, the
 * archive and the snippet, all inside that service). It never throws and never fails the job: a link that cannot be
 * read is one failed page, and the source keeps the search snippet it already holds.
 */
export async function readPlatformLink(
  content: PlatformContentService,
  target: { id: string; url: string },
  ask: PlatformLinkAsk,
  log: (message: string) => void,
): Promise<PlatformLinkRead> {
  const failed = (costMicroUsd: number): PlatformLinkRead => ({
    outcome: {
      kind: 'FAILED',
      id: target.id,
      failure: DeepJobReadFailure.NOT_READABLE,
      attempts: 1,
    },
    costMicroUsd,
  });
  try {
    const answer = await content.read({
      url: target.url,
      userId: ask.userId,
      deepResearchJobId: ask.jobId,
      deepResearchBudgetMicroUsd: ask.budgetMicroUsd,
    });
    if (answer.status === PlatformContentStatus.OK) {
      const costMicroUsd = Math.max(0, answer.costMicroUsd ?? 0);
      // A search snippet or a bare title is not the page: nothing was read, and the source keeps its snippet.
      const read =
        answer.record.provenance !== PlatformContentProvenance.SNIPPET &&
        hasPageText(answer.record);
      const page = read ? platformRecordPage(answer.record) : null;
      return page === null
        ? failed(costMicroUsd)
        : { outcome: { kind: 'READ', id: target.id, page }, costMicroUsd };
    }
    return answer.status === PlatformContentStatus.BLOCKED
      ? failed(Math.max(0, answer.costMicroUsd ?? 0))
      : PLAIN;
  } catch (error) {
    log(`research.deep platform link read failed: ${describeErrorForLog(error)}`);
    return { ...failed(0), unanswered: true };
  }
}

/** A read that never answered, or a paid one that failed, is not the owner's to pay; its hold stays on the cap. */
export function isUnpaidLinkRead(read: PlatformLinkRead): boolean {
  return read.unanswered === true || (read.outcome?.kind === 'FAILED' && read.costMicroUsd > 0);
}
