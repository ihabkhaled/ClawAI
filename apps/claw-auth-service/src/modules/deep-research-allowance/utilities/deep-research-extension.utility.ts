import { DeepResearchExtendRefusal, type DeepResearchExtendRequest } from '@claw/shared-types';

import { type DeepResearchAdmissionRow } from '../types/deep-research-allowance.types';
import {
  type DeepResearchExtensionFacts,
  type DeepResearchExtensionRow,
  type DeepResearchTopUpOfDay,
} from '../types/deep-research-extension.types';
import { creditRequestIdFor } from './deep-research-decision.utility';

/** One credit request id per top-up of an attempt. */
export function extensionCreditRequestIdFor(
  row: Pick<DeepResearchAdmissionRow, 'id' | 'attempt'>,
  sequence: number,
): string {
  return `${creditRequestIdFor(row)}:x${String(sequence)}`;
}

/** An approval key stands for one pause and one amount. */
export function sameApproval(
  stored: Pick<DeepResearchExtensionRow, 'pauseId' | 'addMicroUsd' | 'expectedTotalMicroUsd'>,
  ask: DeepResearchExtendRequest,
): boolean {
  return (
    stored.pauseId === ask.pauseId &&
    stored.addMicroUsd === BigInt(ask.addMicroUsd) &&
    stored.expectedTotalMicroUsd === BigInt(ask.expectedTotalMicroUsd)
  );
}

/** Why a new top-up of a running job may not take money, or null. */
export function extensionRefusal(
  facts: DeepResearchExtensionFacts,
): DeepResearchExtendRefusal | null {
  const total = facts.applied.reduce(
    (sum, topUp) => sum + topUp.addMicroUsd,
    (facts.row.budgetMicroUsd ?? 0n) + facts.addMicroUsd,
  );
  if (total !== facts.expectedTotalMicroUsd) return DeepResearchExtendRefusal.CONFLICT;
  if (!facts.mayStart) return DeepResearchExtendRefusal.NOT_ALLOWED;
  const overLimit =
    facts.addMicroUsd < facts.minTopUpMicroUsd ||
    total > facts.maxBudgetMicroUsd ||
    facts.applied.length >= facts.maxExtensionsPerJob ||
    facts.chargedTodayMicroUsd + facts.addMicroUsd > facts.dailyChargeCapMicroUsd;
  return overLimit ? DeepResearchExtendRefusal.LIMIT : null;
}

/**
 * What the top-ups written today cost their owner. The refund of a job that started today is taken off with its first
 * charge; one of an earlier day comes off its top-ups here, never below zero.
 */
export function toppedUpToday(topUps: readonly DeepResearchTopUpOfDay[], dayStart: Date): bigint {
  // An earlier attempt of the same request was given back whole.
  const current = topUps.filter((topUp) => topUp.attempt === topUp.admission.attempt);
  const jobs = new Map(current.map(({ admission }) => [admission.id, admission]));
  return [...jobs.values()].reduce((total, job) => {
    const added = current
      .filter((topUp) => topUp.admission.id === job.id)
      .reduce((sum, topUp) => sum + topUp.addMicroUsd, 0n);
    const returned = job.claimedAt < dayStart ? (job.refundedMicroUsd ?? 0n) : 0n;
    return total + (added > returned ? added - returned : 0n);
  }, 0n);
}

/** The stored refusal; a row that names none is read as "no running job", which never asks for more money. */
export function storedRefusalOf(
  extension: Pick<DeepResearchExtensionRow, 'refusal'>,
): DeepResearchExtendRefusal {
  return (
    Object.values(DeepResearchExtendRefusal).find((value) => value === extension.refusal) ??
    DeepResearchExtendRefusal.NOT_ACTIVE
  );
}
