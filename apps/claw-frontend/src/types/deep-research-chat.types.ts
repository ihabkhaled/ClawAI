import type {
  DeepResearchMoneyView,
  DeepResearchQuote,
  DeepResearchQuoteAnswer,
  DeepResearchQuoteLine,
} from '@claw/shared-types';

import type {
  DeepResearchPreflightWarning,
  DeepResearchBlockReason,
  DeepResearchChatStatus,
  DeepResearchGateKind,
  DeepResearchReadRoute,
  DeepResearchSourceOwnership,
  DeepResearchStage,
} from '@/enums/deep-research-chat.enum';
import type { ResearchMode } from '@/enums/research-mode.enum';
import type { ChatLimitNotice, ChatMessage, ModelSelection, ResearchOptions } from '@/types';
import type {
  DeepResearchDisclosureDecision,
  DeepResearchDisclosureText,
  UseDeepResearchDisclosureReturn,
} from '@/types/deep-research-disclosure.types';
import type { DeepResearchPause, DeepResearchScopeDraft } from '@/types/deep-research.types';

/** One model of a surface run (Compare, a chain, a pipeline, a lab) and what it needs. */
export type DeepResearchSurfaceModelCheck = {
  provider: string;
  model: string;
  runs: number;
  warnings: DeepResearchPreflightWarning[];
  estimatedTokens: number;
};

/** `POST /deep-research/surfaces/preflight`: EVERY model of the surface and the sum of all their runs. */
export type DeepResearchSurfacePreflight = {
  models: DeepResearchSurfaceModelCheck[];
  estimatedTokens: number;
  remainingTokens: number | null;
  fits: boolean;
};

/** What a user may pick when buying one Deep research with a budget (auth-service `DeepResearchBudgetTerms`). */
export type DeepResearchBudgetTerms = {
  minMicroUsd: number;
  maxMicroUsd: number;
  defaultMicroUsd: number;
};

/** The picker's range after the credit the person has is taken into account. */
export type DeepResearchBudgetChoice = {
  minMicroUsd: number;
  maxMicroUsd: number;
  initialMicroUsd: number;
};

/** What a user has left this month (auth-service `DeepResearchAllowanceSnapshot`). */
export type DeepResearchAllowance = {
  size: string;
  /** Null: no cap. */
  limit: number | null;
  used: number;
  remaining: number | null;
  priceMicroUsd: number;
  creditAvailableMicroUsd: number;
  /** Administrators are never counted or charged. */
  exempt: boolean;
  blockedBy: DeepResearchBlockReason | null;
  /** The budget picker's terms; absent from an older server, which keeps the flat price. */
  budget?: DeepResearchBudgetTerms | null;
};

/** What a model needs to write a report; absent means the server sent no limits. */
/** `POST /deep-research/preflight`: can this model write a report, and does the allowance cover it. */
export type DeepResearchPreflight = {
  provider: string;
  model: string;
  contextWindowTokens: number | null;
  maxOutputTokens: number | null;
  warnings: DeepResearchPreflightWarning[];
  estimatedTokens: number;
  /** Null: the plan has no token cap. */
  remainingTokens: number | null;
  fits: boolean;
  /**
   * The smaller report the server can write when the full one does not fit. Optional: a server that does not
   * send it simply never shows the choice (the box then offers another model or a later try).
   */
  smallerReport?: { reportWords?: number; fits: boolean; estimatedTokens: number } | null;
  /** The plan's job size and the words of the report this check priced. */
  size?: string;
  reportWords?: number;
  reportLength?: string;
  /** Other writer models whose full report fits the allowance, best first. Null when the report fits. */
  options?: { otherModels: DeepResearchOtherModel[] } | null;
};

export type DeepResearchOtherModel = { provider: string; model: string; estimatedTokens: number };

export type DeepResearchChatSource = {
  index: number;
  url: string;
  host: string;
  title: string | null;
  sourceType: string;
  language: string | null;
  ownershipLabel: DeepResearchSourceOwnership;
  /** Where the label comes from, when the job recorded it. */
  ownershipSource?: string | null;
  readRoute: DeepResearchReadRoute;
  /** False: only a snippet or nothing of the page was read. Absent counts as read. */
  read?: boolean;
  /** The page was tried and gave no text. Absent or false: read, or never tried. */
  openFailed?: boolean;
};

export type DeepResearchChatCoverage = {
  searches: number;
  linksSeen: number;
  pagesRead: number;
  /** Pages read through a feed, an open API, a reading service or an archive copy instead of the live page. */
  pagesReplaced?: number;
  pagesNotOpened: number;
  languages: string[];
};

/** What polling needs of a job, so the raw and the card's view both fit. */
export interface DeepResearchJobProgress {
  status: DeepResearchChatStatus;
  createdAt: string;
  finishedAt: string | null;
  pause?: DeepResearchPause | null;
  expiresAt?: string;
}

/** One source as research-service `DeepJobSourceView` sends it. */
export type DeepResearchWireSource = {
  id: string;
  url: string;
  host: string;
  title: string | null;
  sourceType: string;
  language: string | null;
  readRoute: DeepResearchReadRoute;
  /** Null unless the label is known and has a recorded source. */
  ownershipLabel: DeepResearchSourceOwnership | null;
  ownershipSource: string | null;
  /** True when the page text was read; false when only a snippet or nothing was. */
  read: boolean;
  failureCode: string | null;
  citationIndex: number | null;
};

/**
 * `GET /research/deep/jobs/:id` as research-service sends it (`DeepJobDetail`, the fields the chat
 * card reads). `queuePosition` is from the admission slice, `sources`, `languages` and `hasReport`
 * from the jobs-page slice; there is no coverage object, the card builds it from the counters.
 */
export type DeepResearchWireJob = {
  consentActive?: boolean;
  id: string;
  status: DeepResearchChatStatus;
  /** A free-form stage name; unknown names show as the first stage. */
  stage: string | null;
  /** 1 = next to run; null once the job is not waiting for a slot. */
  queuePosition: number | null;
  languages?: string[];
  hasReport?: boolean;
  queriesUsed: number;
  pagesRead: number;
  sourcesFound: number;
  /** Pages that were opened, read another way, blocked or failed (research-service). Absent on an older server. */
  pagesAttempted?: number;
  pagesReplaced?: number;
  pagesBlocked?: number;
  pagesFailed?: number;
  createdAt: string;
  finishedAt: string | null;
  threadId: string | null;
  sources?: DeepResearchWireSource[];
  pause?: DeepResearchPause | null;
  money?: DeepResearchMoneyView | null;
  /** The owner pause, as the job's detail tells it; see `DeepResearchOwnerPauseJob`. */
  canPause?: boolean;
  pauseRequested?: boolean;
  /** When the job ends at the latest; sent only after a pause moved it. */
  expiresAt?: string;
};

/** `GET /research/deep/jobs/:id`, the fields the chat card reads. */
export type DeepResearchChatJob = {
  /** True while the privacy consent can still be withdrawn. */
  consentActive?: boolean;
  id: string;
  status: DeepResearchChatStatus;
  stage: DeepResearchStage | null;
  queuePosition: number | null;
  queriesUsed: number;
  pagesRead: number;
  sourcesFound: number;
  createdAt: string;
  finishedAt: string | null;
  threadId: string | null;
  sources?: DeepResearchChatSource[];
  coverage?: DeepResearchChatCoverage;
  pause?: DeepResearchPause | null;
  money?: DeepResearchMoneyView | null;
  /** The owner pause, as the job's detail tells it; see `DeepResearchOwnerPauseJob`. */
  canPause?: boolean;
  pauseRequested?: boolean;
  /** When the job ends at the latest; sent only after a pause moved it. */
  expiresAt?: string;
};

/** How the "Deep research" entry reads in the dropdown. */
export type DeepResearchModeEntry = {
  selectable: boolean;
  captionKey: string;
  captionParams: Record<string, string | number>;
};

export type DeepResearchOfferView = {
  /** Null while the feature is off, unreadable or still loading: no entry at all. */
  entry: DeepResearchModeEntry | null;
  /** The server answered, and Deep research is not offered. False while loading or after a failed read. */
  isUnavailable: boolean;
};

export type DeepResearchGateNotice = {
  key: string;
  params?: Record<string, string | number>;
};

export type DeepResearchGateView = {
  kind: DeepResearchGateKind;
  notices: DeepResearchGateNotice[];
  /** Formatted price, when the job costs credit. */
  price: string | null;
  /** The served price in micro-USD the user is shown; sent back with the consent. */
  priceMicroUsd: number | null;
  /** Set when the job is bought with a budget: the picker's range; `priceMicroUsd` is its start value. */
  budget?: DeepResearchBudgetChoice;
  /** The allowance does not cover the full report but does cover the smaller one the server offered. */
  smallerReportOffered?: boolean;
  /** The words of the full report, and of the smaller one when it is offered. */
  reportWords?: number;
  smallerReportWords?: number;
  /** One-click other writers whose full report fits; empty or absent: none to offer. */
  otherModels?: DeepResearchOtherModel[];
  /** The server's quote, when this person pays under it: the range, the options and the retention. */
  quote?: DeepResearchQuote;
};

export type DeepResearchGateInput = {
  eligibleAllowance: DeepResearchAllowance | null;
  /** Null: AUTO (no picked model), or the check failed: nothing to warn about. */
  preflight: DeepResearchPreflight | null;
  /** Set on a surface with several models: every weak model is named, and the allowance is the sum of all runs. */
  surfacePreflight?: DeepResearchSurfacePreflight | null;
  /** The quote answer; absent or null (an older server, a failed read) keeps the allowance's answer. */
  quoteAnswer?: DeepResearchQuoteAnswer | null;
  locale: string;
};

export type DeepResearchSendGuard = {
  gate: DeepResearchGateView | null;
  isOpen: boolean;
  /**
   * Returns true when it took over a Deep research send (it asks the server, then opens the box or
   * calls `send`); false: not Deep research, send now.
   */
  intercept: (
    research: ResearchOptions,
    send: DeepResearchSendCallback,
    subject: DeepResearchSendSubject,
  ) => boolean;
  /** The privacy warning in front of the box (ADR-352). */
  disclosure: UseDeepResearchDisclosureReturn;
  confirm: (choice?: DeepResearchSendChoice) => void;
  close: () => void;
};

/** Called to send; the number is the price the user agreed to pay, null when nothing is charged. */
export type DeepResearchSendCallback = (
  confirmedPriceMicroUsd: number | null,
  choice?: DeepResearchSendChoice,
) => void;

/** What the user picked in the box besides paying: the smaller report. */
export type DeepResearchSendChoice = {
  /** The budget picked (micro-USD) when the job is bought with a budget; it is also the price agreed to. */
  budgetMicroUsd?: number;
  /** The options ticked, at the quoted prices; paid inside the budget. */
  deepResearchOptions?: DeepResearchQuoteLine[];
  smallerReport?: boolean;
  /** Write the report with this model instead of the picked one. */
  model?: { provider: string; model: string };
  /** The answer to the privacy warning, bound to the exact text. */
  disclosureConsent?: DeepResearchDisclosureDecision;
};

/** The words a send is about to research. */
export type DeepResearchSendSubject = {
  topic: string;
  focus?: string;
  /** Puts the redacted words back in the box. Absent when the words are not the person's draft. */
  onRedacted?: (redacted: DeepResearchDisclosureText) => void;
};

export type DeepResearchSendGuardParams = {
  selectedModel: ModelSelection | null;
  /** The other models the surface will run; with this set the check covers all of them. */
  moreModels?: Array<{ provider: string; model: string }>;
  /** A check the server already made (AUTO's suggestion carries one): used instead of asking again. */
  knownPreflight?: DeepResearchPreflight | null;
};

export type DeepResearchGateDialogProps = {
  gate: DeepResearchGateView | null;
  open: boolean;
  onConfirm: (choice?: DeepResearchSendChoice) => void;
  onClose: () => void;
  disclosure?: UseDeepResearchDisclosureReturn;
};

export type DeepResearchBubbleProps = {
  jobId: string;
  message: ChatMessage;
  hasReport: boolean;
};

export type DeepResearchProgressCardProps = {
  job: DeepResearchChatJob | null;
  meta?: DeepResearchCardMeta;
  isLoading: boolean;
  isError: boolean;
  onCancel: () => void;
  cancelOpen: boolean;
  cancelBody: string;
  onCancelOpenChange: (open: boolean) => void;
  isCancelling: boolean;
  onStop: () => void;
  isStopping: boolean;
};

export type DeepResearchReportCardProps = {
  job: DeepResearchChatJob | null;
  meta?: DeepResearchCardMeta;
  onSummarize: () => void;
  isSummarizing: boolean;
};

export type UseDeepResearchJobReturn = {
  job: DeepResearchChatJob | null;
  isLoading: boolean;
  isError: boolean;
  isRunning: boolean;
};

/** AUTO's flag on its answer; the question is the user message just before it. */
export type DeepResearchSuggestion = {
  suggested: true;
  /** The model check chat-service made when it answered (the model that would write, its warnings and sizes). */
  preflight?: DeepResearchPreflight | null;
};

/** What chat-service stored on the job's message for the card: the progress line and how the report ended. */
export type DeepResearchCardMeta = {
  narration: { key: string; params?: { done: number; total: number } } | null;
  /** No model could write the report; the sources are all there is. The job was not counted or charged. */
  sourcesOnly: boolean;
  reportWords: number | null;
  language: string | null;
};

export type DeepResearchSuggestionCardProps = {
  message: ChatMessage;
  suggestion: DeepResearchSuggestion;
};

export type UseDeepResearchCancelReturn = {
  /** The text of the confirmation box. */
  body: string;
  open: boolean;
  setOpen: (open: boolean) => void;
  cancel: () => void;
  isCancelling: boolean;
};

export type UseDeepResearchSuggestionReturn = {
  run: () => void;
  isBusy: boolean;
  guard: DeepResearchSendGuard;
  caption: DeepResearchModeEntry | null;
  /** Deep research is switched off: the card is not shown. */
  isUnavailable: boolean;
  scope: DeepResearchScopeDraft;
  changeScope: (patch: Partial<DeepResearchScopeDraft>) => void;
  /** Why the server refused the send as a plan or credit limit, else null (other errors are toasts). */
  limitNotice: ChatLimitNotice | null;
};

export type UseDeepResearchStopReturn = {
  stop: () => void;
  isStopping: boolean;
};

export type UseDeepResearchBubbleReturn = UseDeepResearchJobReturn & {
  cancel: UseDeepResearchCancelReturn;
  stop: UseDeepResearchStopReturn;
  summary: UseDeepResearchSummarizeReturn;
};

export type UseDeepResearchSummarizeReturn = {
  summarize: () => void;
  isSummarizing: boolean;
};

export type DeepResearchPanelOptionProps = {
  enabled: boolean;
  selected: boolean;
  disabled: boolean;
  onPick: (mode: ResearchMode) => void;
};

export type DeepResearchFocusFieldProps = {
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
};

export type DeepResearchSourceRowProps = { source: DeepResearchChatSource };

export type DeepResearchPendingSend = {
  send: DeepResearchSendCallback;
  priceMicroUsd: number | null;
};

/** A send held while the privacy warning is answered. */
export type DeepResearchFlaggedSend = {
  send: DeepResearchSendCallback;
  subject: DeepResearchSendSubject;
};
