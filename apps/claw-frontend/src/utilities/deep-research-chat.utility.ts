import {
  DEEP_RESEARCH_BLOCK_KEYS,
  DEEP_RESEARCH_REPLACED_ROUTES,
  DEEP_RESEARCH_MESSAGE_TYPE,
  DEEP_RESEARCH_NARRATION_KEYS,
  DEEP_RESEARCH_SOURCES_ONLY_REASON,
  DEEP_RESEARCH_PREFLIGHT_WARNING_KEYS,
} from '@/constants/deep-research-chat.constants';
import { DEEP_RESEARCH_SOURCE_TYPE_LABEL_KEYS } from '@/constants/deep-research-jobs.constants';
import { DEEP_RESEARCH_FOCUS_MAX } from '@/constants/deep-research.constants';
import {
  DeepResearchApiCode,
  DeepResearchBlockReason,
  DeepResearchChatStatus,
  DeepResearchGateKind,
  DeepResearchSourceOwnership,
  DeepResearchStage,
} from '@/enums/deep-research-chat.enum';
import { DeepResearchJobSourceType } from '@/enums/deep-research-jobs.enum';
import { DeepResearchRefusal } from '@/enums/deep-research.enum';
import { MessageRole } from '@/enums/message-role.enum';
import type { ChatMessage } from '@/types';
import type {
  DeepResearchChatJob,
  DeepResearchCardMeta,
  DeepResearchJobProgress,
  DeepResearchPreflight,
  DeepResearchSendChoice,
  DeepResearchWireJob,
  DeepResearchGateInput,
  DeepResearchGateNotice,
  DeepResearchGateView,
  DeepResearchModeEntry,
  DeepResearchSuggestion,
} from '@/types/deep-research-chat.types';
import type { DeepResearchEligibility } from '@/types/deep-research.types';
import { formatMicroUsd } from '@/utilities/credit.utility';
import { allowanceLineOf } from '@/utilities/deep-research-allowance.utility';
import { budgetChoiceOf, budgetTermsOf } from '@/utilities/deep-research-budget.utility';
import { quoteBudgetOf, quoteRefusalOf } from '@/utilities/deep-research-quote.utility';
import { deepJobPollDelayMs, isDeepJobOver } from '@/utilities/deep-research-status.utility';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The job id a Deep research placeholder message carries, or null for any other message. */
export function readDeepResearchJobId(metadata: Record<string, unknown> | null): string | null {
  if (metadata?.['type'] !== DEEP_RESEARCH_MESSAGE_TYPE) {
    return null;
  }
  const deepResearch = metadata['deepResearch'];
  const jobId = isRecord(deepResearch) ? deepResearch['jobId'] : undefined;
  return typeof jobId === 'string' && jobId.length > 0 ? jobId : null;
}

/** AUTO's offer to run Deep research on the question; never starts anything by itself. */
export function readDeepResearchSuggestion(
  metadata: Record<string, unknown> | null,
): DeepResearchSuggestion | null {
  const raw = metadata?.['deepResearchSuggestion'];
  if (!isRecord(raw) || raw['suggested'] !== true) {
    return null;
  }
  const preflight = raw['preflight'];
  const valid =
    isRecord(preflight) &&
    typeof preflight['provider'] === 'string' &&
    typeof preflight['model'] === 'string' &&
    typeof preflight['fits'] === 'boolean' &&
    Array.isArray(preflight['warnings']);
  // The check is the server's: kept as it came, only after the fields the box reads are known to be there.
  return valid
    ? { suggested: true, preflight: preflight as unknown as DeepResearchPreflight }
    : { suggested: true };
}

/** What the job's message says for the card (`metadata.deepResearch`); everything optional, nothing guessed. */
export function readDeepResearchCardMeta(
  metadata: Record<string, unknown> | null,
): DeepResearchCardMeta {
  const raw = metadata?.['deepResearch'];
  const info = isRecord(raw) ? raw : {};
  const narration = info['narration'];
  const key =
    isRecord(narration) && typeof narration['key'] === 'string'
      ? DEEP_RESEARCH_NARRATION_KEYS[narration['key']]
      : undefined;
  const params = isRecord(narration) ? narration['params'] : undefined;
  const counters =
    isRecord(params) && typeof params['done'] === 'number' && typeof params['total'] === 'number'
      ? { done: params['done'], total: params['total'] }
      : undefined;
  const words = info['reportWords'];
  const language = info['language'];
  return {
    narration:
      key === undefined ? null : { key, ...(counters === undefined ? {} : { params: counters }) },
    sourcesOnly: info['partialReason'] === DEEP_RESEARCH_SOURCES_ONLY_REASON,
    reportWords: typeof words === 'number' && Number.isFinite(words) ? words : null,
    language: typeof language === 'string' ? language : null,
  };
}

/** True when the eligibility answer lets the dropdown offer the entry at all. */
function isOffered(eligibility: DeepResearchEligibility | undefined): boolean {
  return (
    eligibility !== undefined &&
    eligibility.allowance !== undefined &&
    eligibility.allowance !== null &&
    eligibility.reason !== DeepResearchRefusal.SWITCHED_OFF &&
    eligibility.reason !== DeepResearchRefusal.PLAN_UNREADABLE
  );
}

/**
 * The dropdown entry and the words beside it: how many are left this month, the price when the count
 * is used, or why it is not available. Null when the feature is off: the entry is simply absent.
 */
export function buildDeepResearchEntry(
  eligibility: DeepResearchEligibility | undefined,
  locale: string,
): DeepResearchModeEntry | null {
  const allowance = eligibility?.allowance;
  if (!isOffered(eligibility) || allowance === undefined || allowance === null) {
    return null;
  }
  if (allowance.blockedBy !== null) {
    return {
      // No credit still lets the user press send, where the refusal explains it and links the top-up.
      selectable: allowance.blockedBy === DeepResearchBlockReason.NO_CREDIT_OR_LIMIT,
      captionKey: DEEP_RESEARCH_BLOCK_KEYS[allowance.blockedBy],
      captionParams: {},
    };
  }
  // The words come from the jobs page's allowance line: one source for both surfaces.
  const line = allowanceLineOf(
    {
      ...allowance,
      budget: budgetTermsOf(allowance.budget),
    },
    locale,
  );
  return { selectable: true, captionKey: line.key, captionParams: line.params };
}

/** The weak-model lines: one model's warnings, or on a surface every weak model named with its own warnings. */
function preflightNotices(input: DeepResearchGateInput): DeepResearchGateNotice[] {
  if (input.surfacePreflight === undefined || input.surfacePreflight === null) {
    return (input.preflight?.warnings ?? []).map((warning) => ({
      key: DEEP_RESEARCH_PREFLIGHT_WARNING_KEYS[warning],
    }));
  }
  return input.surfacePreflight.models
    .filter((check) => check.warnings.length > 0)
    .flatMap((check) => [
      { key: 'deepResearchChat.gate.weakModelName', params: { model: check.model } },
      ...check.warnings.map((warning) => ({ key: DEEP_RESEARCH_PREFLIGHT_WARNING_KEYS[warning] })),
    ]);
}

/**
 * The box of a person who pays under the server's quote: its answer replaces the monthly count. Null when
 * the server quotes nothing and refuses nothing (the older price rule, an administrator).
 */
function quotedGate(input: DeepResearchGateInput): DeepResearchGateView | null {
  const quote = input.quoteAnswer?.quote ?? null;
  const reason = input.quoteAnswer?.reason ?? null;
  if (reason !== null) {
    const refusal = quoteRefusalOf(reason);
    return {
      kind: refusal.kind,
      notices: refusal.kind === DeepResearchGateKind.NO_CREDIT ? [] : [{ key: refusal.noticeKey }],
      price: null,
      priceMicroUsd: null,
    };
  }
  const budget = quote === null ? null : quoteBudgetOf(quote);
  if (quote === null || budget === null) {
    return null;
  }
  return {
    kind: DeepResearchGateKind.PAID,
    notices: preflightNotices(input),
    price: formatMicroUsd(budget.initialMicroUsd, input.locale),
    priceMicroUsd: budget.initialMicroUsd,
    budget,
    quote,
  };
}

/** What the box before sending must say, from the latest answers. `NONE` means send at once. */
export function buildDeepResearchGate(input: DeepResearchGateInput): DeepResearchGateView {
  const { eligibleAllowance: allowance, surfacePreflight, preflight, locale } = input;
  if (allowance === null) {
    return { kind: DeepResearchGateKind.NONE, notices: [], price: null, priceMicroUsd: null };
  }
  const quoted = quotedGate(input);
  if (quoted !== null) {
    return quoted;
  }
  const price = formatMicroUsd(allowance.priceMicroUsd, locale);
  if (allowance.blockedBy === DeepResearchBlockReason.NO_CREDIT_OR_LIMIT) {
    return { kind: DeepResearchGateKind.NO_CREDIT, notices: [], price, priceMicroUsd: null };
  }
  if (allowance.blockedBy !== null) {
    return {
      kind: DeepResearchGateKind.BLOCKED,
      notices: [{ key: DEEP_RESEARCH_BLOCK_KEYS[allowance.blockedBy] }],
      price: null,
      priceMicroUsd: null,
    };
  }
  const notices = preflightNotices(input);
  const fitsFull = surfacePreflight?.fits ?? preflight?.fits ?? true;
  if (!fitsFull) {
    notices.push({ key: 'deepResearchChat.gate.allowanceShort' });
  }
  // The smaller report is only offered when the server said it fits; a server that sends nothing offers nothing.
  const single = (surfacePreflight ?? null) === null;
  const smallerReportOffered = !fitsFull && single && preflight?.smallerReport?.fits === true;
  const otherModels = !fitsFull && single ? (preflight?.options?.otherModels ?? []) : [];
  const words = {
    ...(preflight?.reportWords === undefined || !single
      ? {}
      : { reportWords: preflight.reportWords }),
    ...(smallerReportOffered && preflight?.smallerReport?.reportWords !== undefined
      ? { smallerReportWords: preflight.smallerReport.reportWords }
      : {}),
    ...(otherModels.length > 0 ? { otherModels } : {}),
  };
  const isPaid = !allowance.exempt && allowance.limit !== null && (allowance.remaining ?? 0) <= 0;
  const budgetTerms = budgetTermsOf(allowance.budget);
  if (isPaid && budgetTerms !== null) {
    // The monthly jobs are used: one more is bought with a budget the person picks, held from credit.
    const budget = budgetChoiceOf(budgetTerms, allowance.creditAvailableMicroUsd);
    if (budget === null) {
      return { kind: DeepResearchGateKind.NO_CREDIT, notices: [], price, priceMicroUsd: null };
    }
    return {
      kind: DeepResearchGateKind.PAID,
      notices,
      price: formatMicroUsd(budget.initialMicroUsd, locale),
      priceMicroUsd: budget.initialMicroUsd,
      budget,
      smallerReportOffered,
      ...words,
    };
  }
  if (isPaid) {
    if (allowance.creditAvailableMicroUsd < allowance.priceMicroUsd) {
      return { kind: DeepResearchGateKind.NO_CREDIT, notices: [], price, priceMicroUsd: null };
    }
    return {
      kind: DeepResearchGateKind.PAID,
      notices,
      price,
      priceMicroUsd: allowance.priceMicroUsd,
      smallerReportOffered,
      ...words,
    };
  }
  return {
    kind: notices.length > 0 ? DeepResearchGateKind.WARN : DeepResearchGateKind.NONE,
    notices,
    price: null,
    priceMicroUsd: null,
    smallerReportOffered,
    ...words,
  };
}

/** Not over yet: working, waiting in line or paused. */
export const isDeepJobRunning = (job: DeepResearchJobProgress | null): boolean =>
  job !== null && !isDeepJobOver(job);

/** How long until a card asks again: never while the tab is hidden, else as `deepJobPollDelayMs` says. */
export function deepCardPollDelay(
  job: DeepResearchJobProgress | null,
  isVisible: boolean,
  now: number,
): number | false {
  return !isVisible || job === null ? false : deepJobPollDelayMs(job, now);
}

/** The API's error code, when the send route refused for a Deep research reason. */
export function readDeepResearchApiCode(error: unknown): DeepResearchApiCode | null {
  const code = isRecord(error) ? error['code'] : undefined;
  return Object.values(DeepResearchApiCode).find((known) => known === code) ?? null;
}

/** The card's view of the job research-service sends: coverage is built from the counters and sources. */
export function toDeepResearchChatJob(wire: DeepResearchWireJob): DeepResearchChatJob {
  const sources = (wire.sources ?? [])
    .map((source, position) => ({
      index: source.citationIndex ?? position + 1,
      url: source.url,
      host: source.host,
      title: source.title,
      sourceType: source.sourceType,
      language: source.language,
      ownershipLabel: source.ownershipLabel ?? DeepResearchSourceOwnership.UNKNOWN,
      ownershipSource: source.ownershipSource,
      readRoute: source.readRoute,
      read: source.read,
      openFailed: !source.read && source.failureCode !== null,
    }))
    .sort((a, b) => a.index - b.index);
  return {
    id: wire.id,
    status: wire.status,
    stage:
      Object.values(DeepResearchStage).find((known) => known === wire.stage) ??
      (wire.status === DeepResearchChatStatus.WRITING ? DeepResearchStage.WRITING : null),
    queuePosition: wire.queuePosition,
    queriesUsed: wire.queriesUsed,
    pagesRead: wire.pagesRead,
    sourcesFound: wire.sourcesFound,
    createdAt: wire.createdAt,
    finishedAt: wire.finishedAt,
    threadId: wire.threadId,
    ...(wire.pause === undefined || wire.pause === null ? {} : { pause: wire.pause }),
    ...(wire.money === undefined || wire.money === null ? {} : { money: wire.money }),
    ...(wire.consentActive === true ? { consentActive: true } : {}),
    ...(wire.canPause === true ? { canPause: true } : {}),
    ...(wire.pauseRequested === true ? { pauseRequested: true } : {}),
    ...(wire.expiresAt === undefined ? {} : { expiresAt: wire.expiresAt }),
    sources,
    coverage: {
      searches: wire.queriesUsed,
      linksSeen: wire.sourcesFound,
      pagesRead: wire.pagesRead,
      pagesReplaced:
        wire.pagesReplaced ??
        (wire.sources ?? []).filter(
          (source) => source.read && DEEP_RESEARCH_REPLACED_ROUTES.has(source.readRoute),
        ).length,
      pagesNotOpened: wire.pagesFailed ?? sources.filter((source) => source.openFailed).length,
      languages: wire.languages ?? [],
    },
  };
}

/** Stop writing is offered while the report is being written. */
export const canStopDeepJob = (job: DeepResearchChatJob | null): boolean =>
  job !== null && job.status === DeepResearchChatStatus.WRITING && job.finishedAt === null;

/** Cancelling is only offered before the report is being written. */
export const canCancelDeepJob = (job: DeepResearchChatJob | null): boolean =>
  job !== null &&
  (job.status === DeepResearchChatStatus.QUEUED ||
    job.status === DeepResearchChatStatus.RUNNING ||
    job.status === DeepResearchChatStatus.PAUSED_OWNER) &&
  job.finishedAt === null;

/** The question AUTO answered: the newest user message among those just before the suggestion. */
export function pickSuggestionQuestion(messages: ChatMessage[]): string | null {
  const users = messages
    .filter((message) => message.role === MessageRole.USER && message.content.trim().length > 0)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  return users[0]?.content ?? null;
}

/** The focus a Deep research send carries: trimmed, capped like the page's form, absent when empty. */
export function deepFocusOf(research: { focus?: string }): string | undefined {
  const focus = research.focus?.trim().slice(0, DEEP_RESEARCH_FOCUS_MAX);
  return focus === undefined || focus === '' ? undefined : focus;
}

/** The words for a source's kind (news, official, forum ...), or null for a kind this build does not know. */
export function sourceTypeKeyOf(sourceType: string): string | null {
  const known = Object.values(DeepResearchJobSourceType).find((type) => type === sourceType);
  return known === undefined ? null : DEEP_RESEARCH_SOURCE_TYPE_LABEL_KEYS[known];
}

/** The model that writes: the one the user picked in the box, else the one the check named. */
export function chosenWriter(
  writer: { provider: string; model: string } | null,
  choice: DeepResearchSendChoice | undefined,
): { provider: string; model: string } | null {
  return choice?.model ?? writer;
}

/** The line above a report that ended short: no model could write it, or it is shorter than planned. */
export function reportNoticeKey(
  sourcesOnly: boolean,
  status: DeepResearchChatStatus,
): string | null {
  if (sourcesOnly) {
    return 'deepResearchChat.report.sourcesOnly';
  }
  return status === DeepResearchChatStatus.COMPLETED_PARTIAL
    ? 'deepResearchChat.report.partial'
    : null;
}
