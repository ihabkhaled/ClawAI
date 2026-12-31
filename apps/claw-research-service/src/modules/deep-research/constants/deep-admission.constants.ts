import { HttpStatus } from '@nestjs/common';
import { DeepResearchAdmissionReason } from '@claw/shared-types';

import { DeepJobRefusal } from '../enums/deep-job-refusal.enum';

// invariant(wire): one line per option kind.
export const DEEP_JOB_OPTIONS_MAX = 4;
// invariant(db-column): the largest value the column that stores the units holds.
export const DEEP_JOB_OPTION_UNITS_MAX = 2_147_483_647;

/** Routes of auth-service the research side calls (CONTRACTS section 3). Internal, service token. */
export const DEEP_ALLOWANCE_ADMIT_PATH = '/api/v1/internal/deep-research/admit';
export const DEEP_ALLOWANCE_SETTLE_PATH = '/api/v1/internal/deep-research/settle';
export const DEEP_ALLOWANCE_QUOTE_PATH = '/api/v1/internal/deep-research/quote';
export const DEEP_ALLOWANCE_MONEY_PATH = '/api/v1/internal/deep-research/money';
export const DEEP_ALLOWANCE_EXTEND_PATH = '/api/v1/internal/deep-research/extend';
export const DEEP_ALLOWANCE_SNAPSHOT_PATH = '/api/v1/internal/deep-research/allowance';
/** The route of chat-service that checks the report can be paid for before a page or API start is admitted. */
export const DEEP_WRITER_PREFLIGHT_PATH = '/api/v1/internal/chat/deep-research/preflight';

/** Error codes the user, and chat-service, see. The frontend maps them to its 13-language text. */
export const DEEP_CONSENT_REQUIRED_CODE = 'DEEP_RESEARCH_CONSENT_REQUIRED';
export const DEEP_CONSENT_REQUIRED_MESSAGE_KEY = 'research.deep.consent_required';
/** Its code is `DEEP_RESEARCH_NO_CREDIT_OR_LIMIT` (the refusal prefix plus the reason). */
export const DEEP_NO_CREDIT_OR_LIMIT_MESSAGE_KEY = 'research.deep.no_credit_or_limit';
export const DEEP_ADMISSION_UNAVAILABLE_CODE = 'DEEP_RESEARCH_ADMISSION_UNAVAILABLE';
export const DEEP_ADMISSION_UNAVAILABLE_MESSAGE_KEY = 'research.deep.admission_unavailable';
export const DEEP_REQUEST_KEY_TAKEN_CODE = 'DEEP_RESEARCH_REQUEST_KEY_TAKEN';
export const DEEP_REQUEST_KEY_TAKEN_MESSAGE_KEY = 'research.deep.request_key_taken';
export const DEEP_NOT_DELETABLE_CODE = 'DEEP_RESEARCH_STILL_ACTIVE';
export const DEEP_NOT_DELETABLE_MESSAGE_KEY = 'research.deep.still_active';

/** An answer to a pause that was decided another way, or is not the pause the person saw. */
export const DEEP_PAUSE_DECIDED_CODE = 'DEEP_RESEARCH_PAUSE_DECIDED';
export const DEEP_PAUSE_DECIDED_MESSAGE_KEY = 'research.deep.pause_decided';
export const DEEP_PAUSE_UNAVAILABLE_CODE = 'DEEP_RESEARCH_PAUSE_UNAVAILABLE';
export const DEEP_PAUSE_UNAVAILABLE_MESSAGE_KEY = 'research.deep.pause_unavailable';
export const DEEP_NOTHING_TO_FINISH_CODE = 'DEEP_RESEARCH_NOTHING_TO_FINISH';
export const DEEP_NOTHING_TO_FINISH_MESSAGE_KEY = 'research.deep.nothing_to_finish';
/** The approval key of the second limit accepted at the start: one per job, so it is charged once. */
export const DEEP_SECOND_LIMIT_KEY_PREFIX = 'auto:';

/** Idempotency key of a start from chat: the user message id (CONTRACTS section 4). */
export const DEEP_CHAT_REQUEST_KEY_PREFIX = 'chat:';
export const DEEP_PAGE_REQUEST_KEY_PREFIX = 'page:';

/** Marks a job row that was written down but not yet admitted by auth-service. Never shown, never run. */
export const DEEP_JOB_ADMITTING_STAGE = 'ADMITTING';
/** The sweep took a stale, unanswered start to release its hold; a late retry of the same request must wait. */
export const DEEP_JOB_RELEASING_STAGE = 'RELEASING';
/** Until admitted, a job is due never. */
// invariant(unit): a far-future instant that no clock reaches; the admitted job sets its real start.
export const DEEP_JOB_NOT_YET_DUE = new Date('2999-12-31T00:00:00.000Z');

/** Audit resource name of a job, and the audit event kinds. */
export const DEEP_JOB_AUDIT_RESOURCE = 'deep_research_job';

// invariant(unit): a hold id, a user id and a key are short opaque text; anything longer is not ours.
export const DEEP_REQUEST_KEY_MAX_CHARS = 120;
export const DEEP_REQUEST_KEY_PATTERN = /^[A-Za-z0-9_:.-]+$/u;

// invariant(protocol): auth-service answers are small JSON; a reply larger than this is not read.
export const DEEP_CONTEXT_SUMMARY_MAX_CHARS = 2000;
export const DEEP_FOCUS_MAX_CHARS = 500;

/** invariant(unit): milliseconds in a second, to turn a seconds setting into a timer. */
export const DEEP_MS_PER_SECOND = 1000;

/** invariant(unit): seconds in a minute, to turn a minutes setting into milliseconds. */
export const DEEP_SECONDS_PER_MINUTE = 60;

/** Which refusal each answer of auth-service's admit becomes. */
export const DEEP_ADMISSION_REASON_REFUSALS: ReadonlyMap<
  DeepResearchAdmissionReason,
  DeepJobRefusal
> = new Map([
  [DeepResearchAdmissionReason.PLAN_OFF, DeepJobRefusal.NOT_ON_PLAN],
  [DeepResearchAdmissionReason.NO_CREDIT_OR_LIMIT, DeepJobRefusal.NO_CREDIT_OR_LIMIT],
  [DeepResearchAdmissionReason.EMAIL_NOT_VERIFIED, DeepJobRefusal.EMAIL_NOT_VERIFIED],
  [DeepResearchAdmissionReason.ACCOUNT_TOO_NEW, DeepJobRefusal.ACCOUNT_TOO_NEW],
  [DeepResearchAdmissionReason.PLAN_UNREADABLE, DeepJobRefusal.PLAN_UNREADABLE],
  [DeepResearchAdmissionReason.BUDGET_OUT_OF_RANGE, DeepJobRefusal.BUDGET_OUT_OF_RANGE],
]);

/** invariant(unit): the longest language tag we accept (a language and up to three subtags). */
export const DEEP_LANGUAGE_TAG_MAX_CHARS = 35;

/** auth-service's own answer for a request id it never admitted: code and the entity its message starts with. */
export const DEEP_ALLOWANCE_UNKNOWN_REQUEST_CODE = 'DEEP_RESEARCH_REQUEST_UNKNOWN';
export const DEEP_ALLOWANCE_RELEASED_REQUEST_CODE = 'DEEP_RESEARCH_REQUEST_RELEASED';

/**
 * Statuses that say auth-service as a whole is out of reach (gateway errors, throttling, a refused token, a
 * route that is not there on an old build): a retry round stops. Any other refusal belongs to one job only.
 */
export const DEEP_ALLOWANCE_OUTAGE_STATUSES: ReadonlySet<number> = new Set([
  HttpStatus.UNAUTHORIZED,
  HttpStatus.FORBIDDEN,
  HttpStatus.NOT_FOUND,
  HttpStatus.REQUEST_TIMEOUT,
  HttpStatus.TOO_MANY_REQUESTS,
  HttpStatus.BAD_GATEWAY,
  HttpStatus.SERVICE_UNAVAILABLE,
  HttpStatus.GATEWAY_TIMEOUT,
]);

/** The gauge the dashboard alert reads: how long the oldest finished job has waited for its settlement. */
export const DEEP_OLDEST_OWED_METRIC = 'claw_research_deep_oldest_unsettled_age_seconds';

// invariant(wire): Prisma's codes for a transaction that ran out of time, or that no pool connection came free for.
export const DEEP_TRANSACTION_UNAVAILABLE_CODES: ReadonlySet<unknown> = new Set([
  'RUNTIME.TRANSACTION_TIMEOUT',
  'DRIVER.CONNECTION_FAILED',
]);

// invariant(wire): how often a repeated press re-reads the first press's row while it waits (the wait itself is the setting).
export const DEEP_PENDING_POLL_MS = 250;

/** Languages a person may pick one by one; "all" has its own list. */
export const DEEP_CHOSEN_LANGUAGES_MAX = 60; // invariant(security): bounds the list one request can make the planner work through
