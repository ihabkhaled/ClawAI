import {
  DEEP_RESEARCH_ACTIVE_CHAT_STATUSES,
  DEEP_RESEARCH_BLOCK_KEYS,
  DEEP_RESEARCH_MESSAGE_TYPE,
  DEEP_RESEARCH_PREFLIGHT_WARNING_KEYS,
} from '@/constants/deep-research-chat.constants';
import { DEEP_RESEARCH_POLL_MAX_AGE_MS } from '@/constants/deep-research-jobs.constants';
import { DEEP_RESEARCH_POLL_MS } from '@/constants/deep-research.constants';
import {
  DeepResearchApiCode,
  DeepResearchBlockReason,
  DeepResearchChatStatus,
  DeepResearchGateKind,
  DeepResearchSourceOwnership,
  DeepResearchStage,
} from '@/enums/deep-research-chat.enum';
import { DeepResearchRefusal } from '@/enums/deep-research.enum';
import { MessageRole } from '@/enums/message-role.enum';
import type { ChatMessage } from '@/types';
import type {
  DeepResearchChatJob,
  DeepResearchJobProgress,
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
  return isRecord(raw) && raw['suggested'] === true ? { suggested: true } : null;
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
  const line = allowanceLineOf(allowance, locale);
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

/** What the box before sending must say, from the latest answers. `NONE` means send at once. */
export function buildDeepResearchGate(input: DeepResearchGateInput): DeepResearchGateView {
  const { eligibleAllowance: allowance, surfacePreflight, preflight, locale } = input;
  if (allowance === null) {
    return { kind: DeepResearchGateKind.NONE, notices: [], price: null, priceMicroUsd: null };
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
  if (!(surfacePreflight?.fits ?? preflight?.fits ?? true)) {
    notices.push({ key: 'deepResearchChat.gate.allowanceShort' });
  }
  const isPaid = !allowance.exempt && allowance.limit !== null && (allowance.remaining ?? 0) <= 0;
  if (isPaid) {
    if (allowance.creditAvailableMicroUsd < allowance.priceMicroUsd) {
      return { kind: DeepResearchGateKind.NO_CREDIT, notices: [], price, priceMicroUsd: null };
    }
    return {
      kind: DeepResearchGateKind.PAID,
      notices,
      price,
      priceMicroUsd: allowance.priceMicroUsd,
    };
  }
  return {
    kind: notices.length > 0 ? DeepResearchGateKind.WARN : DeepResearchGateKind.NONE,
    notices,
    price: null,
    priceMicroUsd: null,
  };
}

export const isDeepJobRunning = (job: DeepResearchJobProgress | null): boolean =>
  job !== null && DEEP_RESEARCH_ACTIVE_CHAT_STATUSES.has(job.status);

/**
 * How long until a card asks again: never while the tab is hidden, the job ended, or the job is older
 * than the bound (false = stop).
 */
export function deepCardPollDelay(
  job: DeepResearchJobProgress | null,
  isVisible: boolean,
  now: number,
): number | false {
  if (!isVisible || job === null || !isDeepJobRunning(job)) {
    return false;
  }
  return now - Date.parse(job.createdAt) > DEEP_RESEARCH_POLL_MAX_AGE_MS
    ? false
    : DEEP_RESEARCH_POLL_MS;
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
      readRoute: source.readRoute,
    }))
    .sort((a, b) => a.index - b.index);
  return {
    id: wire.id,
    status: wire.status,
    stage: Object.values(DeepResearchStage).find((known) => known === wire.stage) ?? null,
    queuePosition: wire.queuePosition,
    queriesUsed: wire.queriesUsed,
    pagesRead: wire.pagesRead,
    sourcesFound: wire.sourcesFound,
    createdAt: wire.createdAt,
    finishedAt: wire.finishedAt,
    threadId: wire.threadId,
    sources,
    coverage: {
      searches: wire.queriesUsed,
      linksSeen: wire.sourcesFound,
      pagesRead: wire.pagesRead,
      pagesNotOpened: (wire.sources ?? []).filter((source) => !source.read).length,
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
  (job.status === DeepResearchChatStatus.QUEUED || job.status === DeepResearchChatStatus.RUNNING) &&
  job.finishedAt === null;

/** The question AUTO answered: the newest user message among those just before the suggestion. */
export function pickSuggestionQuestion(messages: ChatMessage[]): string | null {
  const users = messages
    .filter((message) => message.role === MessageRole.USER && message.content.trim().length > 0)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  return users[0]?.content ?? null;
}
