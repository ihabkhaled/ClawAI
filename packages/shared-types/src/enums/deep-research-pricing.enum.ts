/**
 * Words of the Deep research price rule where a job is paid from credit up to a limit the person accepts.
 * No released image runs that rule yet.
 * Every string is a wire and database word, so a rename is a breaking change.
 */

/** Which price rule a job runs under. Copied to the job when it starts and never read again from settings. */
export enum DeepResearchPricePolicyVersion {
  /** The monthly count, the flat price and the bought budget (ADR-307, ADR-311). A row with no version is this. */
  INCLUDED_OR_BOUGHT = 1,
  /** Paid from the user's credit up to a limit they accept. */
  ACCEPTED_LIMIT = 2,
}

/** How a job under `ACCEPTED_LIMIT` is paid. `EXEMPT` is an administrator. */
export enum DeepResearchPaymentMode {
  WALLET = 'WALLET',
  EXEMPT = 'EXEMPT',
}

/**
 * Why a person may not start a job under `ACCEPTED_LIMIT`, in the order the server checks. Separate from
 * `DeepResearchAdmissionReason`, which today's images parse and would refuse an unknown word of.
 */
export enum DeepResearchEligibilityReason {
  FEATURE_OFF = 'FEATURE_OFF',
  ACCOUNT_NOT_ACTIVE = 'ACCOUNT_NOT_ACTIVE',
  EMAIL_NOT_VERIFIED = 'EMAIL_NOT_VERIFIED',
  ACCOUNT_TOO_NEW = 'ACCOUNT_TOO_NEW',
  PLAN_UNREADABLE = 'PLAN_UNREADABLE',
  NOT_PAID_PLAN = 'NOT_PAID_PLAN',
  /** The server cannot price a job now; nothing is taken. */
  PRICING_UNAVAILABLE = 'PRICING_UNAVAILABLE',
  LIMIT_OUT_OF_RANGE = 'LIMIT_OUT_OF_RANGE',
  /** A chosen option is no longer offered at the price the person saw: quote again. */
  OPTIONS_CHANGED = 'OPTIONS_CHANGED',
  CONSENT_REQUIRED = 'CONSENT_REQUIRED',
  ACTIVE_JOB_LIMIT = 'ACTIVE_JOB_LIMIT',
  DAILY_SPEND_LIMIT = 'DAILY_SPEND_LIMIT',
  PLATFORM_LIMIT = 'PLATFORM_LIMIT',
  NO_CREDIT = 'NO_CREDIT',
}

/** One part of a price the person sees: the search and report, or one option they add. */
export enum DeepResearchPriceLineKey {
  BASE = 'BASE',
  AUDIOVISUAL_VIDEO = 'AUDIOVISUAL_VIDEO',
  EXTRA_LANGUAGES = 'EXTRA_LANGUAGES',
  EXHAUSTIVE_SEARCH = 'EXHAUSTIVE_SEARCH',
  SECOND_REVIEW = 'SECOND_REVIEW',
}

/** Why the money of a finished job is settled, as research-service reports it. Every other end returns everything. */
export enum DeepResearchSettleCause {
  /** A report was delivered, also after "finish now" or at the limit. */
  DELIVERED = 'DELIVERED',
  /** The owner stopped the job: the work used until then is charged, and each part past the full-price share in full. */
  CANCELLED_BY_OWNER = 'CANCELLED_BY_OWNER',
}

/** Whether prices are still announced as not final. */
export enum DeepResearchPricePhase {
  TRIAL = 'TRIAL',
  FINAL = 'FINAL',
}

/** What the person chose, at the start, to happen when the accepted limit is used up. */
export enum DeepResearchBudgetChoice {
  ASK = 'ASK',
  FINISH = 'FINISH',
  CONTINUE_TO_SECOND_LIMIT = 'CONTINUE_TO_SECOND_LIMIT',
}

/** The job statuses in which no work runs and no worker holds the job. */
export enum DeepResearchPauseState {
  /** The limit is used up and the person is asked. */
  PAUSED_BUDGET = 'PAUSED_BUDGET',
  /** A top-up is being charged. */
  EXTENDING = 'EXTENDING',
  PAUSED_OWNER = 'PAUSED_OWNER',
  /** Waiting for something outside the job, such as a provider. */
  WAITING_REMOTE = 'WAITING_REMOTE',
}

/** Why a job is paused. Only `BUDGET_REACHED` offers a top-up. */
export enum DeepResearchPauseReason {
  BUDGET_REACHED = 'BUDGET_REACHED',
  OWNER = 'OWNER',
  CONSENT = 'CONSENT',
  PROVIDER_OUTAGE = 'PROVIDER_OUTAGE',
  BUSY = 'BUSY',
}
