/** How much work one Deep research job may do. A plan setting. */
export enum DeepResearchJobSize {
  STANDARD = 'STANDARD',
  LARGE = 'LARGE',
}

/** What pays for a job: the plan's monthly count, the user's credit, or nothing (administrator). */
export enum DeepResearchBillingKind {
  INCLUDED = 'INCLUDED',
  PAID = 'PAID',
  EXEMPT = 'EXEMPT',
}

/** Where a person started the job. A model never starts one. */
export enum DeepResearchJobOrigin {
  PAGE = 'PAGE',
  CHAT = 'CHAT',
}

/** What a job is doing now, shown to its owner. */
export enum DeepResearchStage {
  PLANNING = 'PLANNING',
  SEARCHING = 'SEARCHING',
  READING = 'READING',
  NOTES = 'NOTES',
  GAPS = 'GAPS',
  WRITING = 'WRITING',
  DONE = 'DONE',
}

/** auth-service's answer when a job asks to start. */
export enum DeepResearchAdmissionOutcome {
  INCLUDED = 'INCLUDED',
  PAID = 'PAID',
  EXEMPT = 'EXEMPT',
  /** The monthly count is used and credit covers the price: ask the user first. */
  NEEDS_CONSENT = 'NEEDS_CONSENT',
  REFUSED = 'REFUSED',
}

export enum DeepResearchAdmissionReason {
  PLAN_OFF = 'PLAN_OFF',
  /** The monthly count is used and the credit does not cover one job. */
  NO_CREDIT_OR_LIMIT = 'NO_CREDIT_OR_LIMIT',
  EMAIL_NOT_VERIFIED = 'EMAIL_NOT_VERIFIED',
  ACCOUNT_TOO_NEW = 'ACCOUNT_TOO_NEW',
  PLAN_UNREADABLE = 'PLAN_UNREADABLE',
  /** A bought budget outside the range the registry allows (ADR-311). */
  BUDGET_OUT_OF_RANGE = 'BUDGET_OUT_OF_RANGE',
}

/** How an admitted job ends for the user's count and credit. */
export enum DeepResearchSettlement {
  CONSUME = 'CONSUME',
  RELEASE = 'RELEASE',
}

/** What chat-service says about the report it was asked to write. */
export enum DeepResearchReportOutcome {
  WRITTEN = 'WRITTEN',
  FAILED = 'FAILED',
}

/** How one source was obtained, shown to the reader. */
export enum DeepResearchReadRoute {
  LIVE = 'LIVE',
  FEED = 'FEED',
  API = 'API',
  VENDOR = 'VENDOR',
  ARCHIVE = 'ARCHIVE',
  SNIPPET = 'SNIPPET',
}

export enum DeepResearchSourceType {
  NEWS = 'NEWS',
  AGENCY = 'AGENCY',
  FORUM = 'FORUM',
  BLOG = 'BLOG',
  SOCIAL = 'SOCIAL',
  VIDEO = 'VIDEO',
  ACADEMIC = 'ACADEMIC',
  OFFICIAL = 'OFFICIAL',
  REFERENCE = 'REFERENCE',
  OTHER = 'OTHER',
}

/** Who stands behind an outlet, shown to the reader. UNKNOWN is never shown as a claim. */
export enum DeepResearchOwnershipLabel {
  STATE = 'STATE',
  MAINSTREAM = 'MAINSTREAM',
  INDEPENDENT = 'INDEPENDENT',
  UNKNOWN = 'UNKNOWN',
}
