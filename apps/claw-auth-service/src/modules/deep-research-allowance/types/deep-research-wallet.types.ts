import {
  type DeepResearchLineFacts,
  type DeepResearchQuoteLine,
  type DeepResearchSettleCause,
} from '@claw/shared-types';

import {
  type DeepResearchAdmission,
  type DeepResearchAdmissionLine,
} from '../../../generated/prisma';
import { type DeepResearchSettleReason } from '../enums/deep-research-price-policy.enum';
import { type DeepResearchStartRefusal } from '../enums/deep-research-start-policy.enum';

/** One price line of an admission, as it is written when the job starts. */
export type DeepResearchNewLine = {
  lineKey: string;
  priceMicroUsd: bigint;
  plannedUnits: number;
};

/** The terms a wallet job keeps for its whole life, in the columns they are stored in. */
export type DeepResearchFrozenColumns = Pick<
  DeepResearchAdmission,
  'budgetMicroUsd' | 'priceFormula'
> & {
  budgetMicroUsd: bigint;
  grossMarginBps: number;
  maxCostMicroUsd: bigint;
  acceptedCeilingMicroUsd: bigint;
  refundThresholdBps: number;
  fullPriceBps: number;
  successCoverageBps: number;
};

export type DeepResearchWalletStart = {
  /** `reportRetentionDays`: frozen for this job; 0 = never deleted, null = the platform-wide number. */
  terms: DeepResearchFrozenColumns & { reportRetentionDays: number | null };
  lines: DeepResearchNewLine[];
  dailyChargeCapMicroUsd: bigint;
};

export type DeepResearchWalletDecision =
  | { start: DeepResearchWalletStart; refusal: null }
  | { start: null; refusal: DeepResearchStartRefusal };

export type DeepResearchWalletAsk = {
  budgetMicroUsd?: number;
  options?: readonly DeepResearchQuoteLine[];
  /** The second whole budget the job may go on to by itself. */
  secondLimitMicroUsd?: number;
};

/** What research-service says about the end of a job. */
export type DeepResearchWalletFacts = {
  cause: DeepResearchSettleCause;
  lines: readonly DeepResearchLineFacts[];
  cancelledAt: Date | null;
};

export type DeepResearchStoredLine = Pick<
  DeepResearchAdmissionLine,
  'lineKey' | 'priceMicroUsd' | 'plannedUnits' | 'usedMicroUsd' | 'doneUnits' | 'chargedMicroUsd'
>;

/** What one line came to, in the columns it is stored in. */
export type DeepResearchLineEnd = {
  lineKey: string;
  usedCostMicroUsd: bigint;
  ran: boolean;
  usedMicroUsd: bigint;
  doneUnits: number;
  chargedMicroUsd: bigint;
};

/** Everything the settlement of a wallet job writes, computed once from the frozen terms. */
export type DeepResearchWalletEnd = {
  keepMicroUsd: bigint;
  settleReason: DeepResearchSettleReason;
  cancelledAt: Date | null;
  /** Above 0 means a cap was passed. The platform carries it. */
  overrunCostMicroUsd: bigint;
  lines: DeepResearchLineEnd[];
};

/** The frozen numbers a settlement reads from the row. */
export type DeepResearchFrozenRow = Pick<
  DeepResearchAdmission,
  'budgetMicroUsd' | 'grossMarginBps' | 'refundThresholdBps' | 'fullPriceBps' | 'successCoverageBps'
>;

/** What a running job used so far, for the money its owner sees. */
export type DeepResearchMoneyFacts = {
  /** Held for calls in flight and set aside for the report, as cost. */
  heldCostMicroUsd: number;
  lines: readonly DeepResearchLineFacts[];
};
