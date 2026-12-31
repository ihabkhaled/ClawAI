/** What pays for a job under the second price policy. There is no included and no flat-price mode. */
export enum DeepResearchPaymentMode {
  /** An administrator: nothing is charged. */
  EXEMPT = 'EXEMPT',
  WALLET = 'WALLET',
}

/** Why a job cannot start under the second price policy, in the order the checks run. */
export enum DeepResearchStartRefusal {
  ACCOUNT_NOT_ACTIVE = 'ACCOUNT_NOT_ACTIVE',
  EMAIL_NOT_VERIFIED = 'EMAIL_NOT_VERIFIED',
  /** No plan, or a plan nobody has decided about. Never read as allowed. */
  PLAN_UNREADABLE = 'PLAN_UNREADABLE',
  PLAN_NOT_ALLOWED = 'PLAN_NOT_ALLOWED',
  PRICE_POLICY_NOT_SET = 'PRICE_POLICY_NOT_SET',
  /** The user has not confirmed a budget yet: ask, never fall back to another way of paying. */
  BUDGET_NEEDED = 'BUDGET_NEEDED',
  BUDGET_OUT_OF_RANGE = 'BUDGET_OUT_OF_RANGE',
  /** A chosen option is not on sale at the price the user saw. */
  OPTIONS_CHANGED = 'OPTIONS_CHANGED',
  DAILY_CHARGE_LIMIT = 'DAILY_CHARGE_LIMIT',
  NOT_ENOUGH_CREDIT = 'NOT_ENOUGH_CREDIT',
}

/** What became of an owned claim once its charge was taken. */
export enum DeepResearchWalletActivation {
  ACTIVE = 'ACTIVE',
  /** Another caller took the claim over. */
  LOST = 'LOST',
  /** The user's daily limit was filled by a start that ran at the same moment. */
  OVER_DAILY_LIMIT = 'OVER_DAILY_LIMIT',
}
