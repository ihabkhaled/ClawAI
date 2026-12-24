import type { ChatSurface } from '../../../common/enums/chat-surface.enum';
import type { AssembledContext } from './context.types';
import type { PluginNotice, PluginRef } from './plugin-tools.types';
import type { PluginConnectOutcome, PluginConnectState } from '../enums/plugin-connect-state.enum';

/** A platform plugin-service says the user may use or may connect now. Name and one line only. */
export type PlatformCandidate = {
  slug: string;
  name: string;
  summary: string;
  iconKey: string;
  category: string;
  authKind: string;
  connected: boolean;
  /** Set when connected: the install the platform's tools resolve from. */
  installId?: string | undefined;
};

export type PlatformCandidates = {
  candidates: readonly PlatformCandidate[];
  /** `connections.maxPlatformsPerTurn`. */
  maxPerTurn: number;
  /** `connections.requestTtlMinutes` as milliseconds. */
  requestTtlMs: number;
};

export type PlatformCandidatesRequest = { userId: string; conversationId?: string | undefined };

export type PluginConnectOptions = { connect: boolean; notNow: boolean; neverSuggest: boolean };

/** One connect card as plugin-service describes it. */
export type PluginConnectCard = {
  requestId: string;
  slug: string;
  name: string;
  iconKey: string;
  authKind: string;
  reason: string;
  expiresAt: string;
  options: PluginConnectOptions;
};

export type PluginConnectCreateRequest = {
  userId: string;
  slug: string;
  conversationId: string;
  messageId?: string | undefined;
  surface: string;
};

/** `card` is absent when the user is already connected (or the platform is not to be suggested). */
export type PluginConnectCreateResult =
  | { kind: 'CARD'; card: PluginConnectCard }
  | { kind: 'CONNECTED'; installId?: string | undefined }
  | { kind: 'SKIPPED' };

export type PluginConnectWaitRequest = { userId: string; requestId: string; waitMs: number };

export type PluginConnectWaitResult = { state: PluginConnectState; installId?: string | undefined };

/** The stream frame payload: enough to draw the card, never a token, address or model text. `reason` is a code. */
export type PluginConnectStreamPayload = {
  requestId: string;
  slug: string;
  name: string;
  iconKey: string;
  authKind: string;
  reason: string;
  expiresAt: string;
  messageId?: string | undefined;
  options: PluginConnectOptions;
  /** Set on the RESOLVED frame. */
  outcome?: PluginConnectOutcome | undefined;
};

/** What the connect pause hands back to the turn. */
export type PluginConnectResult = {
  outcome: PluginConnectOutcome;
  installId?: string | undefined;
  card?: PluginConnectCard | undefined;
  /** Set when the user pressed Stop during the wait: aborted, so the turn that follows starts stopped. */
  stopSignal?: AbortSignal | undefined;
};

export type PlatformConnectArgs = {
  userId: string;
  threadId: string;
  messageId?: string | undefined;
  surface: string;
  slug: string;
  /** The user's Stop for this turn, when one is already registered. */
  stopSignal?: AbortSignal | undefined;
};

export type PlatformVerdict = { use: string[]; connect: string | null };

export type TurnMessage = { id: string; role: string; content: string; metadata?: unknown };

/** The latest user message of a window and the turn before it. */
export type TurnTexts = {
  id: string | undefined;
  text: string;
  previousText: string;
  /** Slugs of the platforms the answer before used, so "try again" keeps their tools. */
  previousPlatforms: readonly string[];
};

/** What one message decided about platforms; reused by every context built for the same message. */
export type PlatformDecision = {
  refs: PluginRef[];
  notices: PluginNotice[];
  stopSignal?: AbortSignal | undefined;
  /**
   * Set when the decision is a fact of the moment, not of the message: a Stop, plugin-service or the planner not
   * answering. It is used for the turn that asked and never remembered for the next one (Regenerate, an edit).
   */
  transient?: true | undefined;
};

export type PlatformTurnInput = {
  context: AssembledContext;
  userId: string;
  threadId: string | null;
  messageId?: string | undefined;
  surface: ChatSurface;
  /** The user's message, as stored. */
  text: string;
  /** The turn before it (an assistant answer a short follow-up refers to), when there is one. */
  previousText?: string | undefined;
  /** Slugs of the platforms the answer before it used. */
  previousPlatforms?: readonly string[] | undefined;
  /** The run id every lane, tier and retry of this request shares (see `PluginTurn.runId`). */
  runId?: string | undefined;
  zeroRetention?: boolean | undefined;
};
