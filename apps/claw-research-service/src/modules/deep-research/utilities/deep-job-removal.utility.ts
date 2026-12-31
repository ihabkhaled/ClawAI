import { and } from '@prisma/orm-postgres/orm-client';

import { ResearchJobRemoval, type ResearchJobUpdateInput } from '../../../generated/prisma';
import { DEEP_DELETED_REPORT_MARK } from '../constants/deep-price-policy.constants';
import type { ResearchJobCondition } from '../types/deep-job-condition.types';
import type { DeepJobPlanState } from '../types/deep-research.types';
import { emptyPlanState, planStateOf } from './deep-job-plan-state.utility';

/**
 * What a removed job loses: every text, and everything that says what it was about or where it was asked. Counters,
 * costs, price, status, plan and request key stay: they are the money record. Two things are not in this list, because
 * they decide the price: whether a report existed (write `REMOVED_REPORT` on the rows of `writtenReport` as well) and
 * the counts inside `planState` (replace it with `moneyStateOf` as well).
 */
export const REMOVED_JOB_TEXTS = {
  topic: '',
  questions: [],
  title: null,
  focus: null,
  language: null,
  languages: [],
  countries: [],
  report: null,
  researchPlan: null,
  threadId: null,
  chatUserMessageId: null,
  chatAssistantMessageId: null,
} satisfies ResearchJobUpdateInput;

export const REMOVED_REPORT = {
  reportMarkdown: DEEP_DELETED_REPORT_MARK,
} satisfies ResearchJobUpdateInput;

/**
 * The plan state of a removed job: the counts it is priced on, and none of its words. The newer price rules read how
 * many searches were answered and failed, and what each option did, from here. Without them a delete before the
 * settlement changed what the job cost. Queued searches keep their number only.
 */
export function moneyStateOf(stored: unknown): DeepJobPlanState {
  const { pending, inflight, searchUnits, optionWork } = planStateOf(stored);
  return {
    ...emptyPlanState(),
    pending: pending.map(() => ''),
    inflight: inflight.map(() => ''),
    ...(searchUnits === undefined ? {} : { searchUnits }),
    ...(optionWork === undefined
      ? {}
      : {
          optionWork: Object.fromEntries(
            Object.entries(optionWork).map(([key, work]) => [
              key,
              {
                ...work,
                units: work.units.map((unit) => ({ ...unit, queries: [] })),
                languages: [],
              },
            ]),
          ),
        }),
  };
}

/** Jobs that delivered a written report. An empty text is not a report: `settlementOf` gives such a job back. */
export function writtenReport(): ResearchJobCondition {
  return (job) => and(job.reportMarkdown.isNotNull(), job.reportMarkdown.neq(''));
}

/** True when the owner removed the job; retention and an account deletion hide it too. */
export function removedByOwner(job: {
  deletedAt: Date | null;
  removal: ResearchJobRemoval | null;
}): boolean {
  return (
    job.deletedAt !== null && (job.removal ?? ResearchJobRemoval.OWNER) === ResearchJobRemoval.OWNER
  );
}
