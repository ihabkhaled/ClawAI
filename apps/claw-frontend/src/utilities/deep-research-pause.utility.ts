import { DeepResearchJobStatus, DeepResearchPauseReason } from '@/enums/deep-research.enum';
import type {
  DeepResearchBudgetQuestion,
  DeepResearchPauseJob,
} from '@/types/deep-research-pause.types';
import { parseMajorToMicroUsd } from '@/utilities/credit.utility';
import { deepMoneyViewOf } from '@/utilities/deep-research-money.utility';

/**
 * The budget question of a paused job; null when it asks none, or when a part of it cannot be read (a wrong amount
 * is worse than no button). The browser computes no money: the range and the limit are the server's.
 */
export function deepBudgetQuestionOf(job: DeepResearchPauseJob): DeepResearchBudgetQuestion | null {
  const pause = job.pause ?? null;
  const money = deepMoneyViewOf(job.money);
  if (
    job.status !== DeepResearchJobStatus.PAUSED_BUDGET ||
    pause?.reason !== DeepResearchPauseReason.BUDGET_REACHED ||
    typeof pause.pauseId !== 'string' ||
    typeof pause.revision !== 'number' ||
    money === null
  ) {
    return null;
  }
  const range = pause.topUp ?? null;
  const readable =
    range !== null &&
    Number.isSafeInteger(range.minMicroUsd) &&
    Number.isSafeInteger(range.maxMicroUsd) &&
    range.minMicroUsd > 0 &&
    range.maxMicroUsd >= range.minMicroUsd;
  return {
    pauseId: pause.pauseId,
    revision: pause.revision,
    limitMicroUsd: money.limitMicroUsd,
    topUp: readable ? range : null,
  };
}

/** "Finish now" for a job waiting at its limit, or a running one with an accepted limit that has searched. */
export function canFinishDeepJob(job: DeepResearchPauseJob): boolean {
  if (job.cancelRequested === true || deepMoneyViewOf(job.money) === null) {
    return false;
  }
  if (job.status === DeepResearchJobStatus.PAUSED_BUDGET) {
    return deepBudgetQuestionOf(job) !== null;
  }
  return job.status === DeepResearchJobStatus.RUNNING && job.queriesUsed > 0;
}

/** Whether the job has anything its owner can answer now. */
export function hasDeepJobActions(job: DeepResearchPauseJob): boolean {
  return (
    job.status === DeepResearchJobStatus.EXTENDING ||
    deepBudgetQuestionOf(job) !== null ||
    canFinishDeepJob(job)
  );
}

/** The typed dollars as micro-USD, only inside the range the server allows. */
export function deepTopUpAmountOf(
  typed: string,
  range: DeepResearchBudgetQuestion['topUp'],
): number | null {
  const amount = parseMajorToMicroUsd(typed);
  return range === null ||
    amount === null ||
    amount < range.minMicroUsd ||
    amount > range.maxMicroUsd
    ? null
    : amount;
}
