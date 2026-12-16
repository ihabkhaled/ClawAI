/*
 * The time one search-family run may take. chat-service waits `CHAT_RESEARCH_WAIT_MS` for the whole
 * run and loses every result after it, so research-service stops waiting for other services at
 * `RESEARCH_RUN_WORK_DEADLINE_MS`, counted from the start of the run. SITE_CRAWL is not bounded here:
 * chat waits five minutes for a crawl. Database calls carry no bound of their own and are assumed healthy.
 */

/** Mirrors chat-service `RESEARCH_REQUEST_TIMEOUT_MS` (24 s search + 36 s fetch); services share no code. */
export const CHAT_RESEARCH_WAIT_MS = 60_000;
/*
 * The run's work deadline itself (what is left of `CHAT_RESEARCH_WAIT_MS` after the bundle is stored, the ledger
 * closed and the answer sent) is the registry key `research.run.workDeadlineMs`, default 52 s (rule 76).
 */
/**
 * The highest run deadline the registry may hold.
 * invariant(wire): chat-service gives up on a run after `CHAT_RESEARCH_WAIT_MS` and loses every result after it;
 * the run must end 5 s before that with the last usage settlement (1.5 s) after it (pinned by the time-budget spec).
 * The key's own maximum is the same number, and `ensureDeadlineOrder` clamps to it.
 */
export const RESEARCH_RUN_DEADLINE_CEILING_MS = 53_500;
/**
 * Extraction's own time, kept free by the page phase, so a slow page phase never skips extraction.
 * invariant(timeout): one of the worst-case terms whose sum must fit `CHAT_RESEARCH_WAIT_MS` (the admission test pins the sum).
 */
export const RESEARCH_EXTRACTION_BUDGET_MS = 6_000;
/** The plan lookup of the admission step; past it the plan counts as unreadable. */
export const RESEARCH_PLAN_LOOKUP_BUDGET_MS = 3_000;
/** The admission ledger transaction (Prisma's own defaults, pinned because the sum counts them). */
export const RESEARCH_LEDGER_TX_MAX_WAIT_MS = 2_000;
export const RESEARCH_LEDGER_TX_TIMEOUT_MS = 5_000;
/** How long a delivered result waits for its usage settlement; the settlement itself goes on. */
export const RESEARCH_USAGE_SETTLE_WAIT_MS = 1_500;
/** One call of the shared entitlements adapter (its default; research-service sets none). */
export const ENTITLEMENTS_CALL_TIMEOUT_MS = 5_000;
/** The least page phase the sum of the worst cases must still leave. */
export const RESEARCH_MIN_PAGE_PHASE_MS = 8_000;
/** The warning's reason when extraction stops because the run's time is up. */
export const EXTRACTION_TIME_UP_REASON = 'the time limit for this run was reached.';
