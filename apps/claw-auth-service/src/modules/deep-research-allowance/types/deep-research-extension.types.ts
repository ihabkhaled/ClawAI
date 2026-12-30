import { type DeepResearchExtendRefusal, type DeepResearchExtendRequest } from '@claw/shared-types';

import {
  type DeepResearchAdmission,
  type DeepResearchBudgetExtension,
} from '../../../generated/prisma';

export type DeepResearchExtensionRow = DeepResearchBudgetExtension;

/** What the first step of a top-up found, under the lock of its job. Only `owned` may take money. */
export type DeepResearchExtensionBegin =
  /** Refused with nothing to remember: there is no running job, or the key was used with other figures. */
  | { kind: 'refused'; refusal: DeepResearchExtendRefusal }
  /** This key has its answer. */
  | { kind: 'decided'; extension: DeepResearchExtensionRow }
  /** This or another top-up of the job is still being decided. */
  | { kind: 'undecided'; extension: DeepResearchExtensionRow }
  | { kind: 'owned'; extension: DeepResearchExtensionRow };

export type DeepResearchExtensionBeginInput = {
  admissionId: string;
  ask: DeepResearchExtendRequest;
  dailyChargeCapMicroUsd: bigint;
  maxExtensionsPerJob: number;
  now: Date;
};

export type DeepResearchTopUpRef = Pick<DeepResearchExtensionRow, 'id' | 'admissionId'>;

/** One top-up written today, with what its job gave back. */
export type DeepResearchTopUpOfDay = Pick<DeepResearchExtensionRow, 'attempt' | 'addMicroUsd'> & {
  admission: Pick<DeepResearchAdmission, 'id' | 'attempt' | 'claimedAt' | 'refundedMicroUsd'>;
};

/** The facts, read under the locks, that decide whether a new top-up may take money. */
export type DeepResearchExtensionFacts = {
  row: Pick<DeepResearchAdmission, 'budgetMicroUsd'>;
  addMicroUsd: bigint;
  expectedTotalMicroUsd: bigint;
  applied: ReadonlyArray<Pick<DeepResearchExtensionRow, 'addMicroUsd'>>;
  chargedTodayMicroUsd: bigint;
  dailyChargeCapMicroUsd: bigint;
  maxExtensionsPerJob: number;
};
