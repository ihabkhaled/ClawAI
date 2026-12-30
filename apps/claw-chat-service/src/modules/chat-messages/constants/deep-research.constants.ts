/**
 * Deep research in chat (ADR-307, plan S09/S08). Numbers a person may tune are registry settings
 * (`chat.deepResearch*`); what is here is a name, a route, a code or a shape.
 */

/** The `type` of the placeholder assistant message, next to `image_generation` and `file_generation`. */
export const DEEP_RESEARCH_MESSAGE_TYPE = 'deep_research';
/** The `type` of the message a report's short summary is stored as. */
export const DEEP_RESEARCH_SUMMARY_MESSAGE_TYPE = 'deep_research_summary';
/** The metadata key that carries the job id, the state and the writer's model. */
export const DEEP_RESEARCH_METADATA_KEY = 'deepResearch';
/** Set on an AUTO turn's assistant message that suits Deep research; the interface shows a button. */
export const DEEP_RESEARCH_SUGGESTION_METADATA_KEY = 'deepResearchSuggestion';

/** research-service, internal (`ServiceTokenGuard`), CONTRACTS.md section 4. */
export const DEEP_RESEARCH_JOBS_PATH = '/api/v1/internal/research/deep/jobs';
/** auth-service, internal (`ServiceTokenGuard`): the user's wallet and free credit-model requests; a read that moves nothing. */
export const DEEP_RESEARCH_WALLET_PATH = '/api/v1/internal/credit/wallet';
export const DEEP_RESEARCH_IDEMPOTENCY_PREFIX = 'chat:';

/** Cheapest honest cap on what the client reads back from research-service. */
// invariant(security): a reply from another service is parsed with a size cap, never trusted whole.
export const DEEP_RESEARCH_MAX_EVIDENCE_SOURCES = 400;
// invariant(abuse-bound): per-field caps on text that came from the open web.
export const DEEP_RESEARCH_MAX_NOTE_CHARS = 4_000;
export const DEEP_RESEARCH_MAX_EXCERPT_CHARS = 20_000;
// invariant(security): the stored report read back with the evidence; a longer one is cut.
export const DEEP_RESEARCH_MAX_REPORT_CHARS = 500_000;
// invariant(security): the planner's sub-questions come back as untrusted data and are capped before they become sections.
export const DEEP_RESEARCH_MAX_SUBQUESTIONS = 30;
export const DEEP_RESEARCH_MAX_TOPIC_CHARS = 2_000;

/** Typed codes the client keys on. */
export const DEEP_RESEARCH_CONSENT_REQUIRED_CODE = 'DEEP_RESEARCH_CONSENT_REQUIRED';
export const DEEP_RESEARCH_NO_CREDIT_OR_LIMIT_CODE = 'DEEP_RESEARCH_NO_CREDIT_OR_LIMIT';
export const DEEP_RESEARCH_REFUSED_CODE = 'DEEP_RESEARCH_REFUSED';
export const DEEP_RESEARCH_UNAVAILABLE_CODE = 'DEEP_RESEARCH_UNAVAILABLE';
export const DEEP_RESEARCH_MODEL_REQUIRED_CODE = 'DEEP_RESEARCH_MODEL_REQUIRED';
export const DEEP_RESEARCH_MODEL_NOT_ALLOWED_CODE = 'DEEP_RESEARCH_MODEL_NOT_ALLOWED';
export const DEEP_RESEARCH_ALLOWANCE_TOO_SMALL_CODE = 'DEEP_RESEARCH_ALLOWANCE_TOO_SMALL';
export const DEEP_RESEARCH_WRITER_ALLOWANCE_EXHAUSTED_CODE =
  'DEEP_RESEARCH_WRITER_ALLOWANCE_EXHAUSTED';
export const DEEP_RESEARCH_SURFACE_REFUSED_CODE = 'DEEP_RESEARCH_NOT_AVAILABLE_HERE';
export const DEEP_RESEARCH_RERUN_REFUSED_CODE = 'DEEP_RESEARCH_RERUN_NOT_SUPPORTED';
export const DEEP_RESEARCH_NOT_FINISHED_CODE = 'DEEP_RESEARCH_REPORT_NOT_FINISHED';

export const DEEP_RESEARCH_SURFACE_REFUSED_MESSAGE =
  'Deep research can only be started from a normal chat message.';
export const DEEP_RESEARCH_RERUN_REFUSED_MESSAGE =
  'A Deep research turn cannot be regenerated or edited. Send a new message instead.';

/** Message keys for the interface (the `dr-chat-ui` slice owns the texts). */
export const DEEP_RESEARCH_MESSAGE_KEYS = {
  consent: 'deepResearch.consentRequired',
  noCredit: 'deepResearch.noCreditOrLimit',
  refused: 'deepResearch.refused',
  unavailable: 'deepResearch.unavailable',
  modelRequired: 'deepResearch.modelRequired',
  modelNotAllowed: 'deepResearch.modelNotAllowed',
  allowanceTooSmall: 'deepResearch.allowanceTooSmall',
  writerAllowanceExhausted: 'deepResearch.writerAllowanceExhausted',
  surface: 'deepResearch.notAvailableHere',
  disclosureConsent: 'deepResearch.disclosureConsent',
  disclosureCredential: 'deepResearch.disclosureCredential',
  rerun: 'deepResearch.rerunNotSupported',
  notFinished: 'deepResearch.reportNotFinished',
} as const;

/** The text of the placeholder until the report replaces it; the card is drawn from the metadata. */
export const DEEP_RESEARCH_PLACEHOLDER_TEXT = 'Deep research is running on this question.';
export const DEEP_RESEARCH_PARTIAL_NOTE =
  'This report is partial: your token limit ran out or a section could not be written. The sections below are complete.';
export const DEEP_RESEARCH_FAILED_TEXT =
  'The report could not be written. The job keeps its source list on the Deep research page.';

/** Redis keys. */
export const DEEP_RESEARCH_WRITER_LOCK_PREFIX = 'chat:deep-research:writer:';
export const DEEP_RESEARCH_WRITER_STOP_PREFIX = 'chat:deep-research:stop:';

/** A report heading per part, written into the user's language by the model; these are the English anchors. */
export const DEEP_RESEARCH_PART_SUMMARY = 'Summary';
export const DEEP_RESEARCH_PART_DISAGREEMENTS = 'Where sources disagree';
export const DEEP_RESEARCH_PART_UNVERIFIED = 'What could not be verified';
export const DEEP_RESEARCH_PART_SOURCES = 'Sources';

/** Rough tokens per English word; a reasoning-free estimate, never used to bill. */
// invariant(estimate): a unit conversion for the start check; billing always uses measured provider usage.
export const DEEP_RESEARCH_TOKENS_PER_WORD = 1.5;
// invariant(estimate): characters per token, the same estimator the rest of chat uses.
export const DEEP_RESEARCH_CHARS_PER_TOKEN = 4;
/** Smallest output a section may be asked for; below it the report is cut and marked partial. */
// invariant(provider-limit): a section under this many tokens is a stub, not a section.
export const DEEP_RESEARCH_MIN_SECTION_OUTPUT_TOKENS = 400;
/** Prompt tokens kept free for the section instructions and the part list. */
// invariant(estimate): fixed instruction overhead of one section call.
export const DEEP_RESEARCH_PROMPT_OVERHEAD_TOKENS = 1_200;

/** Redis: who is writing a job's report, and that it was written (so a redelivered event is a no-op). */
export const DEEP_RESEARCH_DONE_PREFIX = 'chat:deep-research:done:';
/** The finished sections of a report still being written (see `WriterCheckpoint`). */
export const DEEP_RESEARCH_PARTS_PREFIX = 'chat:deep-research:parts:';
/** Take the right to write when nobody holds it. */
export const DEEP_RESEARCH_LOCK_ACQUIRE_LUA =
  "if redis.call('SET', KEYS[1], ARGV[1], 'NX', 'PX', ARGV[2]) then return 1 end return 0";
/** Renew it, only while it is still ours. */
export const DEEP_RESEARCH_LOCK_RENEW_LUA =
  "if redis.call('GET', KEYS[1]) == ARGV[1] then redis.call('PEXPIRE', KEYS[1], ARGV[2]) return 1 end return 0";
/** Give it back, only while it is still ours. */
export const DEEP_RESEARCH_LOCK_RELEASE_LUA =
  "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0";

/** The stream-run id and the stop key of one job's writer (never the thread id: the chat goes on meanwhile). */
export const DEEP_RESEARCH_STREAM_RUN_PREFIX = 'deep-research:';

/**
 * AUTO suggests Deep research only when the person asks for exactly that kind of work: an in-depth, sourced,
 * multi-source study. Conservative on purpose: a miss costs one click, a false suggestion costs attention.
 * The list is matched as whole words and phrases by `containsResearchMarker` (the 13 UI languages).
 */
export const DEEP_RESEARCH_SUGGESTION_MARKERS: readonly string[] = [
  'deep research',
  'in-depth research',
  'in depth research',
  'research report',
  'comprehensive report',
  'detailed report with sources',
  'literature review',
  'investigate thoroughly',
  'compare sources',
  'compare what different sources say',
  'recherche approfondie',
  'rapport détaillé',
  'investigación profunda',
  'informe detallado',
  'tiefenrecherche',
  'ausführlicher bericht',
  'pesquisa aprofundada',
  'relatório detalhado',
  'ricerca approfondita',
  'rapporto dettagliato',
  'углублённое исследование',
  'подробный отчёт',
  'بحث معمق',
  'تقرير مفصل',
  '深度研究',
  '详细报告',
  '詳細な調査',
  '심층 조사',
  'शोध रिपोर्ट',
  'ผลวิจัยเชิงลึก',
];
/** A question shorter than this many characters is never suggested, whatever it says. */
// invariant(prompt-shape): the shortest question that can describe an in-depth study; a heuristic for a button hint.
export const DEEP_RESEARCH_SUGGESTION_MIN_CHARS = 60;
/** The recent turns a job starts from, and how much of each (a short context summary for the planner). */
// invariant(prompt-shape): a summary stays short; the job reads sources, not the chat.
export const DEEP_RESEARCH_CONTEXT_TURNS = 4;
export const DEEP_RESEARCH_CONTEXT_TURN_CHARS = 500;

/** routing-service's admin-chosen writer models for Deep research reports (assistant role DEEP_RESEARCH_WRITER). */
export const DEEP_RESEARCH_WRITER_CANDIDATES_PATH =
  '/api/v1/internal/assistant-models/DEEP_RESEARCH_WRITER/candidates';

/** One bracketed group of citation numbers; the numbers inside are checked one by one, not by the pattern. */
export const DEEP_RESEARCH_CITATION_GROUP = /\[([\d\s,;]+)\]/gu;

/** `partialReason` of a message that holds the organised source list because no model could write the report. */
export const DEEP_RESEARCH_SOURCES_ONLY_REASON = 'sources-only';
/** The first line of that message; the interface shows its own translated sentence from the same `partialReason`. */
export const DEEP_RESEARCH_SOURCES_ONLY_NOTE =
  'The report could not be written, so here are the sources the job collected, grouped by kind, with the short notes taken from them. This is not a written report.';
/** Group headings of the source list, in the order they are shown; a kind not listed goes to the last group. */
export const DEEP_RESEARCH_SOURCE_GROUPS: ReadonlyArray<{ type: string; heading: string }> = [
  { type: 'OFFICIAL', heading: 'Official sources' },
  { type: 'ACADEMIC', heading: 'Academic sources' },
  { type: 'AGENCY', heading: 'News agencies' },
  { type: 'NEWS', heading: 'News' },
  { type: 'REFERENCE', heading: 'Reference' },
  { type: 'BLOG', heading: 'Blogs' },
  { type: 'FORUM', heading: 'Forums' },
  { type: 'SOCIAL', heading: 'Social media' },
  { type: 'VIDEO', heading: 'Video' },
  { type: 'OTHER', heading: 'Other sources' },
];
// invariant(abuse-bound): a note comes from the open web; only this many characters of it reach the stored message.
export const DEEP_RESEARCH_SOURCES_ONLY_NOTE_CHARS = 400;

/**
 * What a job is doing now, as interface message keys (never model text). The card maps the job's stage with this;
 * chat-service also stores the key on the message while it writes. GAPS reads as more searching; DONE has no key.
 */
export const DEEP_RESEARCH_STAGE_KEYS: ReadonlyMap<string, string> = new Map([
  ['PLANNING', 'deepResearch.stage.planning'],
  ['SEARCHING', 'deepResearch.stage.searching'],
  ['GAPS', 'deepResearch.stage.searching'],
  ['READING', 'deepResearch.stage.reading'],
  ['NOTES', 'deepResearch.stage.noting'],
  ['WRITING', 'deepResearch.stage.writing'],
]);

// invariant(math): an answer shorter than this is mostly time to the first token, not streaming speed, so it is no sample.
export const DEEP_RESEARCH_SPEED_SHORTEST_ANSWER_TOKENS = 300;

/** The longest "focus" a send may carry; research-service's own limit is the wider one. */
// invariant(wire): the interface's focus box is capped at this many characters (the contract the chat screens were built to).
export const DEEP_RESEARCH_FOCUS_MAX_CHARS = 300;

// invariant(parse): a deliberately low characters-per-token guess (English is about 4 to 5), so the room check errs on refusing.
export const CHARS_PER_TOKEN_ESTIMATE = 3;

// invariant(wire): the writer adds it to a section's further passes; the joiner takes it off.
export const DEEP_RESEARCH_CONTINUED_SUFFIX = ' (continued)';

// invariant(protocol): answers research-service gives again whatever is repeated; any other failure is sent again.
export const DEEP_RESEARCH_FINAL_REFUSALS: ReadonlySet<number> = new Set([400, 404, 422]);
// invariant(protocol): a gateway gave up on a request the model may have answered and billed.
export const DEEP_RESEARCH_GATEWAY_TIMEOUTS: ReadonlySet<number> = new Set([504, 524]);
/** The job's money for its report is used up: the report ends where it is, like a spent allowance. */
export const DEEP_RESEARCH_JOB_MONEY_SPENT_CODE = 'DEEP_RESEARCH_JOB_MONEY_SPENT';
/** Redis: how the paid calls of a job's report ended, until research-service has booked them. */
export const DEEP_RESEARCH_BOOKINGS_PREFIX = 'chat:deep-research:bookings:';
// invariant(wire): the most models research-service prices in one question.
export const DEEP_RESEARCH_MAX_PRICED_MODELS = 20;
// invariant(math): the parts that read the finished sections: disagreements, what could not be verified, summary.
export const DEEP_RESEARCH_CLOSING_CALLS = 3;
// invariant(estimate): tokens a provider's own message wrapping and the notes of one call can add to its prompt.
export const DEEP_RESEARCH_PROMPT_FRAMING_TOKENS = 250;
// invariant(estimate): an answer token read back is counted by its characters, which comes out higher than it was.
export const DEEP_RESEARCH_REREAD_FACTOR = 1.5;
// invariant(math): how much of a section's sources is tried, in turn, when the job's money does not cover them all.
export const DEEP_RESEARCH_BUDGET_EVIDENCE_SHARES: readonly number[] = [1, 0.5, 0.25, 0.125];

// invariant(protocol): the price rule whose report is ordinary token spend of the owner; a newer one needs a funding grant
export const DEEP_RESEARCH_BASE_PRICE_POLICY = 1;

/** research-service's privacy refusals (ADR-352), as the codes and words a chat send answers with. */
export const DEEP_RESEARCH_DISCLOSURE_REFUSALS: ReadonlyMap<
  string,
  { code: string; message: string; messageKey: string }
> = new Map([
  [
    'DEEP_DISCLOSURE_CONSENT_REQUIRED',
    {
      code: 'DEEP_RESEARCH_DISCLOSURE_CONSENT',
      message: 'This question holds sensitive details. Confirm that they may be sent.',
      messageKey: DEEP_RESEARCH_MESSAGE_KEYS.disclosureConsent,
    },
  ],
  [
    'DEEP_DISCLOSURE_CREDENTIAL',
    {
      code: 'DEEP_RESEARCH_DISCLOSURE_CREDENTIAL',
      message: 'This question holds a password or key. Remove it and send again.',
      messageKey: DEEP_RESEARCH_MESSAGE_KEYS.disclosureCredential,
    },
  ],
]);
