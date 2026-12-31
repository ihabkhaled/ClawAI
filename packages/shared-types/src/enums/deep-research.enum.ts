/** How much work one Deep research job may do. A plan setting. */
/** Which languages a Deep research job searches in. Independent of the interface and the report language. */
export enum DeepResearchLanguageScope {
  SINGLE = 'SINGLE',
  AUTOMATIC = 'AUTOMATIC',
  CHOSEN = 'CHOSEN',
  ALL = 'ALL',
}

/**
 * The longest report research-service can ever be set to keep, in characters. chat-service reads a report back up to
 * the same length, so raising the setting never cuts one.
 */
// invariant(wire): both sides of the evidence contract size their text by this number.
export const DEEP_RESEARCH_REPORT_CHARS_CEILING = 2_000_000;

/** The languages of the "all supported languages" scope, and the ones a person may pick from. */
export const DEEP_RESEARCH_LANGUAGES: readonly string[] = [
  'en',
  'ar',
  'de',
  'es',
  'fr',
  'hi',
  'it',
  'ru',
  'pt',
  'th',
  'zh',
  'ja',
  'ko',
  'tr',
  'fa',
  'ur',
  'bn',
  'id',
  'ms',
  'vi',
  'tl',
  'pl',
  'uk',
  'nl',
  'sv',
  'no',
  'da',
  'fi',
  'el',
  'he',
  'ro',
  'hu',
  'cs',
  'sk',
  'bg',
  'sr',
  'hr',
  'sl',
  'lt',
  'lv',
  'et',
  'sw',
  'am',
  'ha',
  'yo',
  'zu',
  'af',
  'ta',
  'te',
  'mr',
  'gu',
  'kn',
  'ml',
  'pa',
];

/** Which publication dates a Deep research job asks engines for. AUTO is worked out from the topic. */
export enum DeepResearchDateScope {
  AUTO = 'AUTO',
  DAY = 'DAY',
  WEEK = 'WEEK',
  MONTH = 'MONTH',
  YEAR = 'YEAR',
  ALL_TIME = 'ALL_TIME',
  CUSTOM = 'CUSTOM',
}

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

export enum DeepResearchExtendRefusal {
  NOT_ACTIVE = 'NOT_ACTIVE',
  CONFLICT = 'CONFLICT',
  NO_CREDIT = 'NO_CREDIT',
  LIMIT = 'LIMIT',
  /** The person may start no such job now: their account or their plan changed since this one began. */
  NOT_ALLOWED = 'NOT_ALLOWED',
}

/** Why the job does not pay for one call of its report writer. */
export enum DeepResearchReportCallRefusal {
  /** The job does not wait for a report, or its price rule has none to pay. */
  NOT_WAITING = 'NOT_WAITING',
  /** The model has no price of its own. */
  NO_PRICE = 'NO_PRICE',
  /** What is left of the money kept for the report is too little. */
  NO_ROOM = 'NO_ROOM',
  /** This operation was already granted once. */
  REPEATED = 'REPEATED',
}

/** How one granted call of the report writer ended. */
export enum DeepResearchReportCallOutcome {
  /** The model gave usable text: the job pays what it cost. */
  ANSWERED = 'ANSWERED',
  /** The request never left, or the provider turned it away unbilled. */
  NOT_SENT = 'NOT_SENT',
  /** Sent, with no usable text: never the owner's to pay. */
  UNUSABLE = 'UNUSABLE',
  /** Sent, then stopped by the owner: the owner pays the tokens the model reported, and nothing when it reported none. */
  STOPPED_BY_OWNER = 'STOPPED_BY_OWNER',
}
