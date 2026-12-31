import {
  DEEP_RESEARCH_REFUSAL_KEYS,
  DEEP_RESEARCH_REFUSAL_PREFIX,
} from '@/constants/deep-research.constants';
import {
  DeepResearchApiCode,
  DeepResearchBlockReason,
  DeepResearchGateKind,
  DeepResearchPreflightWarning,
  DeepResearchReadRoute,
  DeepResearchSourceOwnership,
  DeepResearchStage,
} from '@/enums/deep-research-chat.enum';
import { ResearchSurface } from '@/enums/research-surface.enum';

/** The message `metadata.type` chat-service stores on a Deep research placeholder. */
export const DEEP_RESEARCH_MESSAGE_TYPE = 'deep_research';

// Sources shown before "show all", so a long report is not pushed off screen.
export const DEEP_RESEARCH_SOURCES_PREVIEW = 8;

export const DEEP_RESEARCH_STAGE_KEYS: Readonly<Record<DeepResearchStage, string>> = {
  [DeepResearchStage.PLANNING]: 'deepResearchChat.stage.planning',
  [DeepResearchStage.SEARCHING]: 'deepResearchChat.stage.searching',
  [DeepResearchStage.READING]: 'deepResearchChat.stage.reading',
  [DeepResearchStage.NOTES]: 'deepResearchChat.stage.notes',
  [DeepResearchStage.GAPS]: 'deepResearchChat.stage.gaps',
  [DeepResearchStage.WRITING]: 'deepResearchChat.stage.writing',
  [DeepResearchStage.DONE]: 'deepResearchChat.stage.done',
};

/** Routes that stand in for opening the live page: a page read this way is counted as "read another way". */
export const DEEP_RESEARCH_REPLACED_ROUTES: ReadonlySet<DeepResearchReadRoute> = new Set([
  DeepResearchReadRoute.FEED,
  DeepResearchReadRoute.API,
  DeepResearchReadRoute.VENDOR,
  DeepResearchReadRoute.ARCHIVE,
]);

/**
 * The words of the card's progress line. chat-service stores an interface key (`deepResearch.stage.<name>`), never
 * model text; the five names it sends map to this screen's stage texts. A name not listed shows no line.
 */
export const DEEP_RESEARCH_NARRATION_KEYS: Readonly<Record<string, string>> = {
  'deepResearch.stage.planning': 'deepResearchChat.stage.planning',
  'deepResearch.stage.searching': 'deepResearchChat.stage.searching',
  'deepResearch.stage.reading': 'deepResearchChat.stage.reading',
  'deepResearch.stage.noting': 'deepResearchChat.stage.notes',
  'deepResearch.stage.writing': 'deepResearchChat.stage.writing',
};

/** chat-service's `metadata.deepResearch.partialReason` when no model could write the report. */
export const DEEP_RESEARCH_SOURCES_ONLY_REASON = 'sources-only';

// Other writer models offered as one-click choices; the server lists them best first, so the top few are enough.
export const DEEP_RESEARCH_OTHER_MODELS_SHOWN = 3;

export const DEEP_RESEARCH_BLOCK_KEYS: Readonly<Record<DeepResearchBlockReason, string>> = {
  [DeepResearchBlockReason.PLAN_OFF]: 'deepResearchChat.blocked.planOff',
  [DeepResearchBlockReason.NO_CREDIT_OR_LIMIT]: 'deepResearchChat.blocked.noCreditOrLimit',
  [DeepResearchBlockReason.EMAIL_NOT_VERIFIED]: 'deepResearchChat.blocked.emailNotVerified',
  [DeepResearchBlockReason.ACCOUNT_TOO_NEW]: 'deepResearchChat.blocked.accountTooNew',
  [DeepResearchBlockReason.PLAN_UNREADABLE]: 'deepResearchChat.blocked.planUnreadable',
};

export const DEEP_RESEARCH_OWNERSHIP_KEYS: Readonly<Record<DeepResearchSourceOwnership, string>> = {
  [DeepResearchSourceOwnership.STATE]: 'deepResearchChat.ownership.state',
  [DeepResearchSourceOwnership.MAINSTREAM]: 'deepResearchChat.ownership.mainstream',
  [DeepResearchSourceOwnership.INDEPENDENT]: 'deepResearchChat.ownership.independent',
  [DeepResearchSourceOwnership.UNKNOWN]: 'deepResearchChat.ownership.unknown',
};

export const DEEP_RESEARCH_ROUTE_KEYS: Readonly<Record<DeepResearchReadRoute, string>> = {
  [DeepResearchReadRoute.LIVE]: 'deepResearchChat.route.live',
  [DeepResearchReadRoute.FEED]: 'deepResearchChat.route.feed',
  [DeepResearchReadRoute.API]: 'deepResearchChat.route.api',
  [DeepResearchReadRoute.VENDOR]: 'deepResearchChat.route.vendor',
  [DeepResearchReadRoute.ARCHIVE]: 'deepResearchChat.route.archive',
  [DeepResearchReadRoute.SNIPPET]: 'deepResearchChat.route.snippet',
};

/**
 * Where the dropdown may offer Deep research: every screen that has the dropdown (chat, Compare, in-thread
 * Compare, and the nine labs through OrchestrationPageShell). chat-service answers a Deep research send on
 * any of them with the accepted shape plus `deepResearch: true`; see context/chat-surface-parity-map.md.
 */
export const DEEP_RESEARCH_SURFACE_SUPPORT: Readonly<Record<ResearchSurface, boolean>> = {
  [ResearchSurface.CHAT]: true,
  [ResearchSurface.COMPARE]: true,
  [ResearchSurface.IN_THREAD_COMPARE]: true,
  [ResearchSurface.LAB]: true,
};

export const DEEP_RESEARCH_GATE_TITLE_KEYS: Readonly<Record<DeepResearchGateKind, string>> = {
  [DeepResearchGateKind.PAID]: 'deepResearchChat.gate.paidTitle',
  [DeepResearchGateKind.WARN]: 'deepResearchChat.gate.warnTitle',
  [DeepResearchGateKind.NO_CREDIT]: 'deepResearchChat.gate.noCreditTitle',
  [DeepResearchGateKind.BLOCKED]: 'deepResearchChat.gate.blockedTitle',
  [DeepResearchGateKind.NONE]: 'deepResearchChat.gate.warnTitle',
};

export const DEEP_RESEARCH_GATE_BODY_KEYS: Readonly<Record<DeepResearchGateKind, string>> = {
  [DeepResearchGateKind.PAID]: 'deepResearchChat.gate.paidBody',
  [DeepResearchGateKind.WARN]: 'deepResearchChat.gate.warnBody',
  [DeepResearchGateKind.NO_CREDIT]: 'deepResearchChat.gate.noCreditBody',
  [DeepResearchGateKind.BLOCKED]: 'deepResearchChat.gate.warnBody',
  [DeepResearchGateKind.NONE]: 'deepResearchChat.gate.warnBody',
};

/** Every Deep research refusal code to the words the user reads (13 languages). */
export const DEEP_RESEARCH_ERROR_KEYS: ReadonlyArray<readonly [string, string]> = [
  [DeepResearchApiCode.CONSENT_REQUIRED, 'deepResearchChat.errors.consentRequired'],
  [DeepResearchApiCode.DISCLOSURE_CONSENT, 'deepResearchChat.errors.disclosureConsent'],
  [DeepResearchApiCode.DISCLOSURE_CREDENTIAL, 'deepResearchChat.errors.disclosureCredential'],
  [DeepResearchApiCode.REFUSED, 'deepResearchChat.errors.refused'],
  [DeepResearchApiCode.UNAVAILABLE, 'deepResearchChat.errors.unavailable'],
  [DeepResearchApiCode.MODEL_REQUIRED, 'deepResearchChat.errors.modelRequired'],
  [DeepResearchApiCode.MODEL_NOT_ALLOWED, 'deepResearchChat.errors.modelNotAllowed'],
  [DeepResearchApiCode.ALLOWANCE_TOO_SMALL, 'deepResearchChat.errors.allowanceTooSmall'],
  [
    DeepResearchApiCode.WRITER_ALLOWANCE_EXHAUSTED,
    'deepResearchChat.errors.writerAllowanceExhausted',
  ],
  [DeepResearchApiCode.NOT_AVAILABLE_HERE, 'deepResearchChat.errors.notAvailableHere'],
  [DeepResearchApiCode.RERUN_NOT_SUPPORTED, 'deepResearchChat.errors.rerunNotSupported'],
  [DeepResearchApiCode.REPORT_NOT_FINISHED, 'deepResearchChat.errors.reportNotFinished'],
  [DeepResearchApiCode.STILL_ACTIVE, 'deepResearch.refusal.alreadyRunning'],
  [DeepResearchApiCode.ADMISSION_UNAVAILABLE, 'deepResearchChat.errors.admissionUnavailable'],
  [DeepResearchApiCode.REQUEST_KEY_TAKEN, 'deepResearchChat.errors.requestKeyTaken'],
  [DeepResearchApiCode.NO_RESULT, 'deepResearchChat.errors.reportNotFinished'],
  ['DEEP_RESEARCH_PAUSE_DECIDED', 'deepResearchJobs.errors.pauseDecided'],
  ['DEEP_RESEARCH_PAUSE_UNAVAILABLE', 'deepResearchJobs.errors.pauseUnavailable'],
  ['DEEP_RESEARCH_NOTHING_TO_FINISH', 'deepResearchJobs.errors.nothingToFinish'],
  ['DEEP_RESEARCH_JOB_MONEY_SPENT', 'deepResearchJobs.errors.reportFundsSpent'],
  // The research-service refusals use the jobs page's table: one set of words for both surfaces.
  ...Object.entries(DEEP_RESEARCH_REFUSAL_KEYS).map(([refusal, key]): readonly [string, string] => [
    `${DEEP_RESEARCH_REFUSAL_PREFIX}${refusal}`,
    key,
  ]),
];

export const DEEP_RESEARCH_PREFLIGHT_WARNING_KEYS: Readonly<
  Record<DeepResearchPreflightWarning, string>
> = {
  [DeepResearchPreflightWarning.SMALL_CONTEXT]: 'deepResearchChat.gate.weakModel',
  [DeepResearchPreflightWarning.SMALL_OUTPUT]: 'deepResearchChat.gate.smallOutput',
  [DeepResearchPreflightWarning.UNKNOWN_LIMITS]: 'deepResearchChat.gate.unknownLimits',
  [DeepResearchPreflightWarning.SLOW_STREAMING]: 'deepResearchChat.gate.slowStreaming',
};

// How many messages before an AUTO suggestion are read to find the question it answered.
export const SUGGESTION_LOOKBACK_MESSAGES = 6;

/** The default "no other models" list of a surface send; one shared array keeps the guard's memo stable. */
export const NO_MORE_DEEP_RESEARCH_MODELS: Array<{ provider: string; model: string }> = [];
