/** Deep research as the chat shows it (ADR-307). Mirrors the shared contracts the API sends. */
export enum DeepResearchChatStatus {
  QUEUED = 'QUEUED',
  RUNNING = 'RUNNING',
  WRITING = 'WRITING',
  EXTENDING = 'EXTENDING',
  PAUSED_BUDGET = 'PAUSED_BUDGET',
  PAUSED_OWNER = 'PAUSED_OWNER',
  WAITING_REMOTE = 'WAITING_REMOTE',
  COMPLETED = 'COMPLETED',
  COMPLETED_PARTIAL = 'COMPLETED_PARTIAL',
  CANCELLED = 'CANCELLED',
  FAILED = 'FAILED',
}

export enum DeepResearchStage {
  PLANNING = 'PLANNING',
  SEARCHING = 'SEARCHING',
  READING = 'READING',
  NOTES = 'NOTES',
  GAPS = 'GAPS',
  WRITING = 'WRITING',
  DONE = 'DONE',
}

/** Why admission said no (auth-service `DeepResearchAdmissionReason`). */
export enum DeepResearchBlockReason {
  PLAN_OFF = 'PLAN_OFF',
  NO_CREDIT_OR_LIMIT = 'NO_CREDIT_OR_LIMIT',
  EMAIL_NOT_VERIFIED = 'EMAIL_NOT_VERIFIED',
  ACCOUNT_TOO_NEW = 'ACCOUNT_TOO_NEW',
  PLAN_UNREADABLE = 'PLAN_UNREADABLE',
}

/** Error codes the send route answers with. */
/** Every refusal code the send and job routes answer with (chat-service and research-service). */
export enum DeepResearchApiCode {
  CONSENT_REQUIRED = 'DEEP_RESEARCH_CONSENT_REQUIRED',
  DISCLOSURE_CONSENT = 'DEEP_RESEARCH_DISCLOSURE_CONSENT',
  DISCLOSURE_CREDENTIAL = 'DEEP_RESEARCH_DISCLOSURE_CREDENTIAL',
  NO_CREDIT_OR_LIMIT = 'DEEP_RESEARCH_NO_CREDIT_OR_LIMIT',
  REFUSED = 'DEEP_RESEARCH_REFUSED',
  UNAVAILABLE = 'DEEP_RESEARCH_UNAVAILABLE',
  MODEL_REQUIRED = 'DEEP_RESEARCH_MODEL_REQUIRED',
  MODEL_NOT_ALLOWED = 'DEEP_RESEARCH_MODEL_NOT_ALLOWED',
  ALLOWANCE_TOO_SMALL = 'DEEP_RESEARCH_ALLOWANCE_TOO_SMALL',
  /** The model that would write the report has no free requests or credit left; refused before any search. */
  WRITER_ALLOWANCE_EXHAUSTED = 'DEEP_RESEARCH_WRITER_ALLOWANCE_EXHAUSTED',
  NOT_AVAILABLE_HERE = 'DEEP_RESEARCH_NOT_AVAILABLE_HERE',
  RERUN_NOT_SUPPORTED = 'DEEP_RESEARCH_RERUN_NOT_SUPPORTED',
  REPORT_NOT_FINISHED = 'DEEP_RESEARCH_REPORT_NOT_FINISHED',
  SWITCHED_OFF = 'DEEP_RESEARCH_SWITCHED_OFF',
  NOT_ON_PLAN = 'DEEP_RESEARCH_NOT_ON_PLAN',
  PLAN_UNREADABLE = 'DEEP_RESEARCH_PLAN_UNREADABLE',
  ALREADY_RUNNING = 'DEEP_RESEARCH_ALREADY_RUNNING',
  STILL_ACTIVE = 'DEEP_RESEARCH_STILL_ACTIVE',
  QUEUE_FULL = 'DEEP_RESEARCH_QUEUE_FULL',
  PLATFORM_DAILY_LIMIT = 'DEEP_RESEARCH_PLATFORM_DAILY_LIMIT',
  TOO_MANY_STARTS = 'DEEP_RESEARCH_TOO_MANY_STARTS',
  EMAIL_NOT_VERIFIED = 'DEEP_RESEARCH_EMAIL_NOT_VERIFIED',
  ACCOUNT_TOO_NEW = 'DEEP_RESEARCH_ACCOUNT_TOO_NEW',
  PLATFORM_BUDGET = 'DEEP_RESEARCH_PLATFORM_BUDGET',
  USER_BUDGET = 'DEEP_RESEARCH_USER_BUDGET',
  ADMISSION_UNAVAILABLE = 'DEEP_RESEARCH_ADMISSION_UNAVAILABLE',
  REQUEST_KEY_TAKEN = 'DEEP_RESEARCH_REQUEST_KEY_TAKEN',
  NO_RESULT = 'DEEP_RESEARCH_NO_RESULT',
}

/** `POST /deep-research/preflight` warnings. */
export enum DeepResearchPreflightWarning {
  SMALL_CONTEXT = 'SMALL_CONTEXT',
  SMALL_OUTPUT = 'SMALL_OUTPUT',
  UNKNOWN_LIMITS = 'UNKNOWN_LIMITS',
  SLOW_STREAMING = 'SLOW_STREAMING',
}

/** The chat message's `deepResearch.state`. */
export enum DeepResearchMessageState {
  RESEARCHING = 'RESEARCHING',
  WRITING = 'WRITING',
  WRITTEN = 'WRITTEN',
  PARTIAL = 'PARTIAL',
  FAILED = 'FAILED',
}

/** What the box before sending says. Order is the order shown. */
export enum DeepResearchGateKind {
  /** Nothing to say: send at once. */
  NONE = 'NONE',
  /** Included in the plan, with a warning to read first. */
  WARN = 'WARN',
  /** The monthly count is used: the job costs credit, asked every time. */
  PAID = 'PAID',
  /** No credit and no monthly count left. */
  NO_CREDIT = 'NO_CREDIT',
  /** Not available for another reason (email, new account, plan). */
  BLOCKED = 'BLOCKED',
}

export enum DeepResearchSourceOwnership {
  STATE = 'STATE',
  MAINSTREAM = 'MAINSTREAM',
  INDEPENDENT = 'INDEPENDENT',
  UNKNOWN = 'UNKNOWN',
}

export enum DeepResearchReadRoute {
  LIVE = 'LIVE',
  FEED = 'FEED',
  API = 'API',
  VENDOR = 'VENDOR',
  ARCHIVE = 'ARCHIVE',
  SNIPPET = 'SNIPPET',
}
