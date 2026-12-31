import { type DeepResearchExtendRefusal, type DeepResearchExtendRequest } from '@claw/shared-types';

import {
  type DeepResearchAdmission,
  type DeepResearchBudgetExtension,
} from '../../../generated/prisma';

export type DeepResearchExtensionRow = DeepResearchBudgetExtension;

/** A refused top-up the sweep has not looked at, and whose money its charge would be. */
export type DeepResearchUncheckedTopUp = {
  id: string;
  creditRequestId: string;
  admission: { userId: string; requestId: string; createdAt: Date };
};

/** What the first step of a top-up found, under the lock of its job. Only `owned` may take money. */
export type DeepResearchExtensionBegin =
  /** Refused with nothing to remember: there is no running job, or the key was used with other figures. */
  | { kind: 'refused'; refusal: DeepResearchExtendRefusal }
  /** This key has its answer. */
  | { kind: 'decided'; extension: DeepResearchExtensionRow }
  /** This or another top-up of the job is still being decided. */
  | { kind: 'undecided'; extension: DeepResearchExtensionRow }
  | { kind: 'owned'; extension: DeepResearchExtensionRow };

/** The limits a new top-up is held to, all readable. */
export type DeepResearchExtensionLimits = {
  dailyChargeCapMicroUsd: bigint;
  maxExtensionsPerJob: number;
  minTopUpMicroUsd: bigint;
  maxBudgetMicroUsd: bigint;
};

export type DeepResearchExtensionBeginInput = DeepResearchExtensionLimits & {
  admissionId: string;
  ask: DeepResearchExtendRequest;
  /** The owner could start such a job now. A key that already has its answer keeps it either way. */
  mayStart: boolean;
  now: Date;
};

export type DeepResearchTopUpRef = Pick<DeepResearchExtensionRow, 'id' | 'admissionId'>;

/** One top-up written today, with what its job gave back. */
export type DeepResearchTopUpOfDay = Pick<DeepResearchExtensionRow, 'attempt' | 'addMicroUsd'> & {
  admission: Pick<DeepResearchAdmission, 'id' | 'attempt' | 'claimedAt' | 'refundedMicroUsd'>;
};

/** The facts, read under the locks, that decide whether a new top-up may take money. */
export type DeepResearchExtensionFacts = DeepResearchExtensionLimits & {
  mayStart: boolean;
  row: Pick<DeepResearchAdmission, 'budgetMicroUsd'>;
  addMicroUsd: bigint;
  expectedTotalMicroUsd: bigint;
  applied: ReadonlyArray<Pick<DeepResearchExtensionRow, 'addMicroUsd'>>;
  chargedTodayMicroUsd: bigint;
};
