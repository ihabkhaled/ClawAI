import { DeepResearchBudgetChoice } from '@claw/shared-types';

import {
  type Prisma,
  type ResearchJob,
  ResearchJobBilling,
  ResearchJobStatus,
} from '../../../generated/prisma';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import type { DeepJobAdmitted, DeepJobStartRequest } from '../types/deep-admission.types';
import type { DeepJobOptionTerms } from '../types/deep-job-option.types';
import type { DeepJobPauseCheck, DeepJobPauseRef } from '../types/deep-job-pause.types';
import type { DeepJobActivation, DeepJobAtLimit } from '../types/deep-research.types';
import { stopReasonBeforeSlice } from './deep-job-limits.utility';
import { hasNewerPricePolicy, implementsPricePolicy } from './deep-price-policy.utility';

/** A job with a limit its owner accepted and paid from credit, by a price rule this image runs. */
export function hasAcceptedLimit(
  job: Pick<ResearchJob, 'pricePolicyVersion' | 'billing' | 'requestKey'>,
): job is typeof job & { requestKey: string } {
  return (
    hasNewerPricePolicy(job.pricePolicyVersion) &&
    implementsPricePolicy(job.pricePolicyVersion) &&
    job.billing === ResearchJobBilling.PAID &&
    job.requestKey !== null
  );
}

/**
 * True when a job that stopped waits for its owner instead of ending: its accepted limit is what stopped it, and
 * nothing else would stop it anyway. A job that found nothing new, or whose providers are gone, never asks for money.
 */
export function pausesAtLimit(
  job: ResearchJob,
  reason: DeepJobStopReason,
  check: DeepJobPauseCheck,
): boolean {
  return (
    reason === DeepJobStopReason.COST_CAP &&
    hasAcceptedLimit(job) &&
    job.finishReason === null &&
    job.budgetChoice !== DeepResearchBudgetChoice.FINISH &&
    stopReasonBeforeSlice(
      job,
      check.settings,
      Date.now(),
      { ...check.bounds, maxCostMicroUsd: null },
      check.limits,
    ) === null
  );
}

/** What the second limit adds to the budget, once; null when the owner accepted none or it is used. */
export function secondLimitAddOf(job: ResearchJob): number | null {
  if (
    job.budgetChoice !== DeepResearchBudgetChoice.CONTINUE_TO_SECOND_LIMIT ||
    job.secondLimitMicroUsd === null
  ) {
    return null;
  }
  const add = Number(job.secondLimitMicroUsd - job.priceMicroUsd);
  return add > 0 ? add : null;
}

/** What an added budget may cost the platform at most: the job's own share of cost, rounded up. */
export function addedCostOf(job: ResearchJob, addMicroUsd: number): number {
  const price = Number(job.priceMicroUsd);
  return job.maxCostMicroUsd === null || price <= 0
    ? addMicroUsd
    : Math.ceil((addMicroUsd * Number(job.maxCostMicroUsd)) / price);
}

/** The pause a job is in now; null when it waits for no decision about its budget. */
export function pauseRefOf(job: ResearchJob): DeepJobPauseRef | null {
  const paused =
    job.status === ResearchJobStatus.PAUSED_BUDGET || job.status === ResearchJobStatus.EXTENDING;
  return paused && job.pauseId !== null
    ? { jobId: job.id, pauseId: job.pauseId, revision: job.pauseRevision }
    : null;
}

/** The new caps with what the start promised of each option kept beside them. */
export function newOptionCapsOf(
  stored: unknown,
  caps: readonly DeepJobOptionTerms[],
): DeepJobOptionTerms[] {
  const rows = (Array.isArray(stored) ? stored : []) as Array<Partial<DeepJobOptionTerms>>;
  return caps.map((cap) => ({ ...rows.find((row) => row.key === cap.key), ...cap }));
}

/** The person's choice, only for a job that has an accepted limit; a job of the first rule is written as before. */
export function atLimitFieldOf(
  request: DeepJobStartRequest,
  admitted: DeepJobAdmitted,
): Pick<DeepJobActivation, 'atLimit'> {
  if (!hasNewerPricePolicy(admitted.pricePolicyVersion)) {
    return {};
  }
  const choice = request.budgetChoice ?? DeepResearchBudgetChoice.ASK;
  return {
    atLimit: {
      choice,
      secondLimitMicroUsd:
        choice === DeepResearchBudgetChoice.CONTINUE_TO_SECOND_LIMIT
          ? (request.secondLimitMicroUsd ?? null)
          : null,
    },
  };
}

export function atLimitColumnsOf(
  atLimit: DeepJobAtLimit | undefined,
): Pick<Prisma.ResearchJobUpdateManyMutationInput, 'budgetChoice' | 'secondLimitMicroUsd'> {
  return atLimit === undefined
    ? {}
    : {
        budgetChoice: atLimit.choice,
        secondLimitMicroUsd:
          atLimit.secondLimitMicroUsd === null ? null : BigInt(atLimit.secondLimitMicroUsd),
      };
}
