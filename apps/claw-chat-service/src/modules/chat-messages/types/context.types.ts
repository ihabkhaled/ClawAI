import type { QuestionOffer } from './question-set.types';
import type { AnswerPreviewSink } from './answer-preview.types';
import type { MemoryTextOrigin } from '../../../common/enums/memory-text-origin.enum';
import type { AppApprovalListener } from './app-approval.types';
import type { OversizedFile } from './oversized-file.types';
import { type ChatMessage, type RoutingMode } from '../../../generated/prisma';
import type { ChatSurface } from '../../../common/enums/chat-surface.enum';
import type { ToolTurn } from './tool-turn.types';
import type { PluginNotice, PluginRef, PluginTaint } from './plugin-tools.types';
import type {
  ConversationContextManifest,
  ModelTokenBudget,
  SelectedConversation,
} from './context-composer.types';
import type { CrossThreadRetrievalResult } from './cross-thread-retrieval.types';
import type { AttachmentDeliveryPlan } from './attachment-delivery.types';
import type { AttachmentMemoryPart, StoredImageObservation } from './attachment-memory.types';
import type { FileMediaSummary } from './video-delivery.types';
import type { ThreadSettings } from './execution.types';
import type { ResearchOptions } from './research-options.types';
import type { ResearchRunResponse } from './research.types';
import type { TurnIntentPayload } from '@claw/shared-types';
import type { FileWork } from '../../file-turn/types/file-work.types';
import type { ResearchClaimView } from './research-validation.types';

export type FileChunkResponse = {
  id: string;
  fileId: string;
  chunkIndex: number;
  content: string;
};

/**
 * What file-service returns for one attachment. Mirrors
 * `InternalFileContentResponse` in claw-file-service.
 *
 * `content` and `extractedText` are NOT interchangeable, and confusing them is
 * the whole of ADR-095. `content` is base64 of the original bytes — right for a
 * vision model looking at an image, meaningless to a text model looking at a
 * PDF. `extractedText` is the readable text the parsers produced, and it is
 * null until extraction finishes.
 *
 * Consult `ingestionStatus` before concluding a file has no text: PENDING and
 * PROCESSING mean "not yet", never "empty".
 */
export type FileContentResponse = {
  id: string;
  filename: string;
  mimeType: string;
  content: string | null;
  // Optional on the wire so a file-service that predates ADR-095 still parses.
  extractedText?: string | null;
  ingestionStatus?: FileIngestionState;
  extractionError?: string | null;
  /**
   * A processed video's probe facts (multimodal batch 8). Absent for every
   * other file and from a file-service that predates the field.
   */
  media?: FileMediaSummary;
};

export type FileIngestionState = 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';

export type WorkspaceCitation = {
  id: string;
  title: string;
  type: string;
  provider: string;
  url: string | null;
  snippet: string | null;
};

/** Where a plugin tool call happens: the thread and the user message that mentioned the plugin. */
export type PluginTurn = {
  threadId?: string | undefined;
  messageId?: string | undefined;
  /**
   * One value for the whole user request: every Compare lane, escalation tier, fallback model, lab step and
   * redelivery of it shares it. plugin-service's run ledger makes a change happen once per run id.
   */
  runId?: string | undefined;
  /** True for a zero-retention turn: plugin-service keeps no result text and blanks the approval preview. */
  zeroRetention?: boolean | undefined;
};

export type AssembledContext = {
  /** True when the Runtime V2 run this turn belongs to is read-only: the loop refuses every non-read tool request. */
  runReadOnly?: boolean;
  /** The exact file this turn has to write, read from the request before any model (file-turn). */
  fileWork?: FileWork;
  /** The fenced evidence block of the thread's platform links (ADR-271); untrusted, rendered after research. */
  mediaLinkEvidence?: string;
  /** Files downloaded from a public link: their transcript is rendered inside an untrusted fence. */
  linkedMediaFileIds?: string[];
  /** The answer-language note of a linked-media turn, bound to the user's own stored message. */
  linkedLanguageNote?: LinkedLanguageNote;
  /**
   * Files whose text did not fit the answering model's window, with their WHOLE text, so the answer step can read
   * them in parts instead of answering from a cut (ADR-231). Absent or empty when everything fitted.
   */
  oversizedFiles?: readonly OversizedFile[];
  userId: string;
  systemPrompt: string | null;
  /**
   * Text that changes every turn of one run (a tool result), kept apart from
   * `systemPrompt`. It is the LAST part of the system message, and on the cached
   * Anthropic body it is a separate block after the cache breakpoint: one changed
   * byte inside the cached block rewrites the whole prefix instead of reading it.
   */
  systemPromptTail?: string | null;
  threadMessages: ChatMessage[];
  memories: MemoryRecordResponse[];
  contextPackItems: AssembledPackItem[];
  fileContents: FileContentResponse[];
  /**
   * How many files the turn attached. Can exceed `fileContents.length`: a file
   * with nothing readable yet (a video still processing) is not delivered, and
   * an attachment-only turn must still tell the model a file was sent
   * (rule 42 §18). Absent when nothing was attached.
   */
  requestedAttachmentCount?: number;
  /**
   * Ids in `fileContents` attached in EARLIER turns of the thread and carried
   * into this follow-up so the model keeps the evidence (ADR-152). Never
   * counted in `requestedAttachmentCount`.
   */
  earlierFileIds?: string[];
  /** Image descriptions saved on earlier answers, for the files in `earlierFileIds`. */
  rememberedImages?: readonly StoredImageObservation[];
  /**
   * What the helpers wrote about this turn's files. Every call that spreads this
   * context appends to the same array, so a multi-call mode stores it once on its
   * final answer. Absent when the turn carries no file.
   */
  attachmentMemory?: AttachmentMemoryPart[];
  workspaceCitations: WorkspaceCitation[];
  /** Evidence items produced by a research run (web search, fetch, etc). */
  researchEvidence: ResearchEvidenceCitation[];
  /**
   * What research-service concluded about the evidence's figures (ADR-243). Derived from web pages: it is shown only
   * inside an untrusted fence. Absent from an older research-service and when there was nothing to assess.
   */
  researchValidation?: ResearchClaimView[];
  /** Id of the ResearchRun whose evidence is in `researchEvidence` (for trace). */
  researchRunId: string | null;
  /** Warnings produced by the research run (e.g. fetch failures). */
  researchWarnings: string[];
  /**
   * Whether the user ASKED for web research on this turn.
   *
   * Separate from "did it produce anything", and that separation is the whole
   * point. The capability statement used to be attached only when evidence or
   * warnings existed, so a run that failed cleanly produced neither and the
   * model was told nothing at all — and answered "I can't browse the web" from
   * its training prior. The refusal was loudest exactly when research had
   * failed, which is the moment the user most needs the truth.
   */
  researchRequested: boolean;
  /**
   * Search-first asked the search providers for this turn, whatever came back. Its results ride in the system prompt, not
   * in `researchEvidence`, so this is how the vendor's own search knows not to run a second, paid one.
   */
  ownSearchRan?: boolean;
  /**
   * Which tools actually ran: `web_search`, `web_fetch`, `web_fetch:user_url`,
   * `web_extract`, `search:<provider>`.
   *
   * Populated by research-service and, until now, never shown to the model.
   * Evidence arrived with no provenance, so the model could not distinguish a
   * page it had been given from a search snippet about that page.
   */
  researchToolsUsed: string[];
  /**
   * True when an orchestration lane (compare, consensus, escalation) OR one of
   * the 7 lab modes (repair, decompose, best-of-n, cost-ensemble, verifier,
   * pipeline, role-pack) has already merged research-enricher evidence into
   * `systemPrompt` as raw text.
   *
   * `researchRequested` / `researchEvidence` / `researchWarnings` stay at their
   * defaults on this path — the evidence is prose already folded into
   * `systemPrompt` by `ResearchEnricherManager.buildEvidenceBlock`, not the
   * structured citations `formatResearchBlock` renders — so re-triggering
   * `formatResearchBlock` from this flag would print a second, contradictory
   * "NO usable web evidence" block over evidence that is right above it.
   *
   * This flag exists purely so `hasResearchGrounding` still fires and the
   * final-user-turn reminder (`withResearchGrounding`) still gets appended.
   * Without it, an orchestration lane's or a lab mode's evidence lived ONLY in
   * the system message — the exact shape measured insufficient on 2026-09-11
   * (see `research-grounding.constants.ts`) — and a small local model
   * (kimi-k3, kimi-k2.7) confabulated a confident, zero-citation answer
   * instead of grounding on it. The single-chat path never had this gap
   * because `ContextAssemblyManager.assemble` sets `researchRequested` itself.
   *
   * The 3 lanes set it by calling `injectResearchEvidenceIntoContext` directly
   * before their fan-out; the 7 lab modes set it indirectly, by passing
   * `researchEvidenceInstruction` to `ChatContextGatewayManager.build`, which
   * calls the same function. See ADR-118.
   */
  researchGroundingInjected?: boolean;
  /** Set on a normal chat turn that may end with a question block (rich answers, stage 6). */
  questionsOffered?: QuestionOffer;
  /**
   * The platform's note about a chat save this turn (ADR-134), repeated on the
   * final user turn by the prompt builders. Prompt-only: routing, fast path,
   * search-first and quality checks read the user's own words, never this.
   * Absent on every turn that saved nothing.
   */
  saveTurnNote?: string;
  /**
   * The public address this deployment is served at, for the hidden platform
   * self-awareness block (ADR-136). Read from configuration when the request is
   * assembled, so a changed domain reaches every model on the next message.
   * Prompt-only: never stored, never returned by an API.
   */
  platformOrigin?: string;
  /** The surface this prompt is for; picks the wording of the platform block. */
  platformSurface?: ChatSurface;
  /** The platform block tells the model how to draw a chart (`chat.richAnswersChartsEnabled`). */
  chartsOffered?: boolean;
  /**
   * The plugins the user @mentioned on this turn. Set by the context gateway (and by
   * normal chat from the user turn's metadata); read by the `callProvider` chokepoint,
   * which runs the plugin tool loop when it is non-empty. Every surface that builds its
   * context through the gateway therefore gets the same behaviour (rule 59).
   */
  pluginRefs?: readonly PluginRef[];
  /**
   * Whether text the user did not write has reached this run (a tool result, web results, a step's output passed on):
   * the run's one shared taint flag, only ever raised (N1). A change a tool makes asks again once it is raised.
   */
  pluginTaint?: PluginTaint;
  /**
   * True when `pluginRefs` were chosen by the platform from the message (no `@` mention): the loop then
   * offers a capped list of tools, READ first.
   */
  platformAuto?: boolean;
  /**
   * True only when the client that sent this turn can show a connect or approval card (the web app sends
   * `platformCards: true`). Without it a turn never pauses for a card: it answers at once with the notice, so a
   * client that cannot show the card (the coding agent, a tab loaded before the deploy) is never left waiting.
   */
  platformCards?: boolean;
  /** Set on an agent run that asked for permission cards: the loop hands it the question and how it ended. */
  approvalListener?: AppApprovalListener;
  /**
   * What happened to a platform this turn needed but the user had not connected (declined, timed out,
   * connected). The plugin tool loop writes it on the answer's `pluginNotices`, so a reload shows it.
   */
  platformNotices?: readonly PluginNotice[];
  /**
   * The thread and user message the @mentioned tools run for. Set next to `pluginRefs`; the
   * `callProvider` chokepoint hands them to the plugin tool loop so a consent request is tied to
   * its conversation and message (the card, and "allow for this chat", need both).
   */
  pluginTurn?: PluginTurn;
  /**
   * Set on every round the media tool loop sends, so the `callProvider` chokepoint does not
   * start a second loop inside it. Absent on a fresh turn.
   */
  mediaToolsHandled?: boolean;
  /**
   * Set only on the ONE call that produces the user-visible answer of a many-candidate surface
   * (Consensus, Best-of-N, ...). Candidates and sub-steps never carry it, so they never get the
   * media tools; this call may.
   */
  mediaFinalStep?: boolean;
  /**
   * What routing's intent classifier decided this turn should produce (ADR-218). Set by
   * normal chat from message.routed; read by the media-tool eligibility so a MODEL intent
   * replaces the keyword lists. Absent on every surface without a routing decision.
   */
  turnIntent?: TurnIntentPayload;
  /**
   * Completed Runtime V2 tool rounds, oldest first.
   *
   * Runtime V2 tools execute client-side across an SSE hop, so the provider
   * transcript cannot live on a call stack — it is rebuilt from here on every
   * continuation. Each request builder renders these into its own dialect
   * (Anthropic's tool result is a `user` turn, which no role-preserving
   * transform can produce from an OpenAI `tool` turn).
   *
   * Optional so every existing construction site keeps compiling; absent and
   * empty both mean "no tool rounds yet".
   */
  toolTurns?: readonly ToolTurn[];
  /**
   * DEPRECATED. The old single number that meant both "how long may the answer
   * be" and "how big may the prompt be". Retained so existing call sites keep
   * compiling and the receipt keeps its shape; read `modelBudget` instead.
   */
  tokenBudget: number;
  /** The four separated quantities. The only correct source of an input budget. */
  modelBudget: ModelTokenBudget;
  /**
   * Which of the thread's messages reached the model this turn, and why the
   * rest did not. Written to the context receipt.
   */
  conversationManifest: ConversationContextManifest;
  /**
   * Material from the user's OTHER conversations, and the reason there is none
   * when there is none. Always present; `selections` is empty unless the thread
   * opted in and something scored. ADR-087.
   */
  crossThread: CrossThreadRetrievalResult;
  /**
   * How each attachment reaches the lane this context is about to be sent to:
   * its FileDeliveryMode and whether its bytes ride the payload (ADR-120).
   *
   * Stamped per lane by `AttachmentDeliveryManager` at the execution
   * chokepoints, and read by every payload builder — so a lane whose model
   * cannot see never receives an `image_url` part, and the recorded mode is
   * what was actually sent. Absent only outside execution (estimates, tests),
   * where the builders keep the provider-level behaviour.
   */
  attachmentDelivery?: AttachmentDeliveryPlan;
  /**
   * One id per assembled turn, shared by every lane, the judge and the critic
   * because they spread this context. Keys the helper-vision reuse, so one
   * image is described (and paid for) once per turn. Absent on hand-built
   * contexts, which then simply do not share a description.
   */
  turnId?: string;
  /**
   * LOCAL_ONLY / PRIVACY_FIRST: an attachment may only be read by a model on
   * the operator's own hardware, so a helper model must be local too.
   */
  mediaLocalOnly?: boolean;
  /** Set on the helper's own call, so it can never recurse into another helper. */
  visionHelperCall?: boolean;
  /** Set on the call whose answer becomes a file: it is never told that a text answer makes none. */
  writesFile?: boolean;
  /**
   * The caller's deadline for the calls made with this context: a Compare lane or a Consensus candidate that ran
   * out of time. The `callProvider` chokepoint aborts the provider request with it and calls no further model; the
   * plugin and media tool loops start no further tool or round. Never set on a context shared between lanes.
   */
  callAbortSignal?: AbortSignal;
  /**
   * Called at the moment a buffered text request leaves for the provider. Set by the chokepoint for one pass of a
   * coding agent's call, so a Stop can tell "the provider has the prompt" (billed) from "nothing was sent" (free).
   */
  onProviderDispatch?: () => void;
  /**
   * Set for one paid call of a coding agent when the live answer preview is on (ADR-337). The transport then reads
   * the provider as a stream and shows the text; the reply it returns is the same as a buffered one.
   */
  answerPreview?: AnswerPreviewSink;
  /**
   * The web Stop of one buffered Ollama answer, held across its rounds (plugins, the crawled-page loop). The
   * registry forgets a key once it is stopped, so a later round learns of the Stop only from this.
   */
  userStopSignal?: AbortSignal;
};

export type ContextAssemblyRequest = {
  userId: string;
  threadMessages: ChatMessage[];
  threadSettings?: ThreadSettings;
  contextPackIds?: string[];
  fileIds?: string[];
  research?: ResearchOptions;
  routingMode?: RoutingMode;
};

export type FetchedContextInputs = {
  memories: AssembledContext['memories'];
  contextPackItems: AssembledContext['contextPackItems'];
  fileContents: AssembledContext['fileContents'];
  earlierFileContents: AssembledContext['fileContents'];
  workspaceCitations: AssembledContext['workspaceCitations'];
  researchRun: ResearchRunResponse | null;
};

export type PreparedContextAssembly = {
  userId: string;
  threadMessages: ChatMessage[];
  threadSettings?: ThreadSettings;
  fileIds?: string[];
  routingMode?: RoutingMode;
  lastUserContent: string;
  retrievalMs: number;
  fetched: FetchedContextInputs;
  filteredFileContents: FileContentResponse[];
  earlierDelivered: string[];
  /** This turn's attached files that were identical copies of another and were merged. */
  mergedAttachmentCopies: number;
  researchWarnings: string[];
  researchEvidence: ResearchEvidenceCitation[];
  researchValidation: ResearchClaimView[];
  researchToolsUsed: string[];
  researchRequested: boolean;
  /** Files the window fit had to cut, with their whole text (ADR-231). */
  oversizedFiles: OversizedFile[];
  /** The platform-link block and downloaded files of the thread (ADR-271). */
  mediaLinkEvidence?: string;
  linkedMediaFileIds?: string[];
  linkedLanguageNote?: LinkedLanguageNote;
};

/** What a turn with platform links adds to its context. */
export type LinkedMediaContextFields = {
  mediaLinkEvidence?: string;
  linkedMediaFileIds?: string[];
  linkedLanguageNote?: LinkedLanguageNote;
};

/**
 * Only the turn with this id gets the note: a turn the platform appends (a continuation, a revision, a lab's sub-task)
 * is written in English, and quoting it would switch the answer's language.
 */
export type LinkedLanguageNote = { messageId: string; note: string };

export type BudgetedContextAssembly = {
  prepared: PreparedContextAssembly;
  platformOrigin: string;
  chartsOffered: boolean;
  modelBudget: ModelTokenBudget;
  conversationBudget: ModelTokenBudget;
  crossThread: CrossThreadRetrievalResult;
  selected: SelectedConversation;
};

export type ResearchEvidenceCitation = {
  id: string;
  title: string | null;
  url: string;
  snippet: string;
  source: string;
  providerKind: string | null;
  publishedAt: string | null;
  confidence: number;
};

export type MemoryRecordResponse = {
  id: string;
  userId: string;
  type: string;
  content: string;
  isEnabled: boolean;
  /**
   * An explicit "always use this" from the author.
   *
   * Optional because memory-service has not always returned it; absent is
   * treated as not pinned rather than as a reason to drop the memory.
   */
  pinned?: boolean;
  /** Where its text came from; absent when not known. */
  textOrigin?: MemoryTextOrigin;
};

/** One context-pack item as it reaches the prompt and the receipt. */
export type AssembledPackItem = {
  content: string | null;
  type: string;
  /** Present when fetched through memory-service's for-chat endpoint. */
  id?: string;
  packId?: string;
  packName?: string;
};

/** memory-service `POST /internal/context-packs/for-chat` response. */
export type ChatPacksResponse = {
  packs?: Array<{
    id: string;
    name: string;
    autoApplied: boolean;
    items: Array<{ id: string; itemType: string; content: string }>;
  }>;
};

export type ContextPackResponse = {
  id: string;
  name: string;
  items: Array<{
    id: string;
    type: string;
    content: string | null;
    sortOrder: number;
  }>;
};

export type WorkspaceSearchHit = {
  id: string;
  title: string;
  type: string;
  provider: string;
  url: string | null;
  snippet: string | null;
};

export type WorkspaceSearchApiResponse = {
  results: WorkspaceSearchHit[];
  total: number;
  query: string;
};
