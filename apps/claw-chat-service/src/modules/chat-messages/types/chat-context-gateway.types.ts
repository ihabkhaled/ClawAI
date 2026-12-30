import { type ChatMessage, type ChatThread, type RoutingMode } from '../../../generated/prisma';

import { type ChatSurface } from '../../../common/enums/chat-surface.enum';
import { type AssembledContext } from './context.types';
import { type ThreadSettings } from './execution.types';
import { type PluginRef } from './plugin-tools.types';
import { type ResearchOptions } from './research-options.types';
import { type SurfacePromisedSearchRun } from './surface-promised-search.types';

/**
 * What a surface has to say to get everything a chat turn gets.
 *
 * An options object, not the seven positional arguments `assemble` takes: the
 * positional form is why callers kept passing `undefined` for things they did
 * not know existed, which is exactly how the coding agent lost cross-thread
 * context and attachments for months without an error.
 */
export type ChatContextRequest = {
  userId: string;
  /** Null for a surface with no thread yet — a lab run started from a bare prompt. */
  threadId: string | null;
  surface: ChatSurface;

  /**
   * Cut the history at this message, so a re-run of an older turn sees what
   * that turn saw rather than everything said since. Chat passes the routed
   * message id; nothing else needs it.
   */
  routedMessageId?: string;
  /** How much history to load. Defaults to the same limit a chat turn uses. */
  historyLimit?: number;
  /**
   * A message of this thread that must stay in the history, first, even when
   * newer rows would push it out of `historyLimit` — the question a coding-agent
   * run is working on. Ignored when it belongs to another thread.
   */
  pinnedMessageId?: string;

  /** Needed to know the model's real context window, not the conservative default. */
  provider?: string;
  model?: string;

  /**
   * Attachments this run must see, when they are not already on the latest
   * user message — a lab mode receives them on its DTO instead.
   */
  fileIds?: string[];

  /**
   * Appended to the thread's system prompt rather than replacing it.
   *
   * A role pack's persona, a pipeline stage's instruction and the agent's tool
   * catalogue are all this. Replacing the system prompt is what made the judge
   * blind to the user's own instructions.
   */
  personaInstruction?: string;

  /**
   * Text the client supplied next to its prompt (a coding-agent run's open files and selection). It is DATA the
   * platform did not write: it is added to the system prompt inside an untrusted fence, cut with a visible note when
   * it does not fit the window, and counted against the history budget like an attachment.
   */
  workspaceContext?: string;

  /**
   * The words whose links are read on a surface that reads none by itself (a read-only agent run whose client asks
   * before changes). The caller passes only what the user typed.
   */
  linkText?: string;

  /**
   * Web-research evidence a caller already gathered (via
   * `ResearchEnricherManager.enrichForOrchestration`) and wants folded into
   * this context — the 7 lab modes (Repair, Decompose, Best-of-N, Verifier,
   * Pipeline, Cost-Ensemble, Role Pack).
   *
   * Deliberately a SEPARATE field from `personaInstruction`, even though both
   * end up merged into `systemPrompt`: this one goes through
   * `injectResearchEvidenceIntoContext`, which also sets
   * `researchGroundingInjected`, so `hasResearchGrounding` fires and the
   * final-user-turn reminder (`withResearchGrounding`) gets appended — the
   * same fix `d0eb97f10` gave Compare/Consensus/Escalation. Routing this
   * through `personaInstruction` (the pre-fix shape) merged the evidence text
   * in but never set the flag, so the reminder silently never fired for any
   * lab mode. See `AssembledContext.researchGroundingInjected`.
   */
  researchEvidenceInstruction?: string;

  /**
   * What this run is actually about, when that is not the last user turn — a
   * decomposed sub-task, or a verifier checking a specific claim.
   */
  intent?: string;

  routingMode?: RoutingMode;
  research?: ResearchOptions;

  /**
   * The plugins the user @mentioned, when the surface received them on its request DTO
   * (Compare, the labs). Absent means "read them off the latest user turn", which is
   * where normal chat and in-thread Compare keep them. Ignored on surfaces that only
   * transform or grade an answer (`PLUGIN_TOOL_SURFACES`).
   */
  pluginRefs?: readonly PluginRef[];

  /**
   * Overrides the thread's answer-length reserve for this call.
   *
   * `ThreadSettings.maxTokens` is the ANSWER length (ADR-086), and a surface
   * whose answers are not chat answers needs its own. A coding-agent turn is
   * usually a single tool call, so reserving the user's chat setting would
   * take that much away from the history and attachments the budget exists to
   * protect.
   */
  maxOutputTokens?: number;

  /**
   * The most the user's other conversations may add, in tokens. Absent means
   * the ordinary share of the window. A coding-agent run sets it, because its
   * context is sent again on every step (ADR-087, ADR-325).
   */
  crossThreadMaxTokens?: number;

  /**
   * Every model this ONE context will be sent to — compare's lanes.
   *
   * The shared context is budgeted against the smallest of their real windows,
   * so no lane is sent more than it can take (rule 51 item 4). Any lane whose
   * window is unknown keeps the conservative fallback for all of them: an
   * unknown lane may be the small one. Ignored when `provider`/`model` is set.
   */
  laneTargets?: readonly ContextLaneTarget[];
};

/** One model a shared context is sent to. */
export type ContextLaneTarget = {
  provider: string;
  model: string;
};

/**
 * The bundle, plus the raw material the caller would otherwise re-fetch.
 *
 * Returning the thread and messages matters: every duplicated `buildContext`
 * existed because callers needed those anyway and it was easier to re-query
 * than to thread them back out.
 */
export type ChatContextBundle = {
  context: AssembledContext;
  thread: ChatThread | null;
  threadSettings: ThreadSettings | undefined;
  /** The history window this context was built from, oldest first. */
  messages: ChatMessage[];
  /** Resolved attachments, whether they came from the request or the thread. */
  fileIds: string[];
  /** Metadata of the latest user message, for callers that record provenance. */
  latestUserMetadata: Record<string, unknown> | null;
  /**
   * A lab run's one evidence workspace (ADR-244), set by the lab after the bundle is built: every answering call of
   * the run shares its searches and its limits.
   */
  searchRun?: SurfacePromisedSearchRun;
};
