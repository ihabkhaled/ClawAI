import {
  type DeepResearchPaymentMode,
  type DeepResearchStartRefusal,
} from '../enums/deep-research-start-policy.enum';
import { type DeepResearchPriceTerms } from './deep-research-price-policy.types';

export type DeepResearchStartSubject = {
  isAdmin: boolean;
  accountActive: boolean;
  emailVerified: boolean;
};

/** The plan in force. The monthly included count is left out on purpose: it does not decide who may start. */
export type DeepResearchStartPlan = {
  isDefault: boolean;
  isTrial: boolean;
  /** null or missing: nobody has decided for this plan yet. */
  deepResearchStartAllowed?: boolean | null;
  slug?: string;
  /** The plan's own days a report is kept; null or missing: the setting of that plan. 0 = never deleted. */
  deepResearchRetentionDays?: number | null;
};

export type DeepResearchPaymentInput = {
  isAdmin: boolean;
  /** null when the price policy is not set or cannot be read. */
  terms: DeepResearchPriceTerms | null;
  budgetMicroUsd: number | undefined;
  range: { minMicroUsd: number; maxMicroUsd: number };
};

export type DeepResearchPayment =
  | { mode: DeepResearchPaymentMode.EXEMPT }
  | { mode: DeepResearchPaymentMode.WALLET; budgetMicroUsd: bigint };

export type DeepResearchPaymentDecision =
  | { payment: DeepResearchPayment; refusal: null }
  | { payment: null; refusal: DeepResearchStartRefusal };

export type DeepResearchSafetyInput = {
  payment: DeepResearchPayment;
  chargedTodayMicroUsd: bigint;
  dailyChargeCapMicroUsd: bigint;
  creditAvailableMicroUsd: bigint;
};
