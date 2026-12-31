import type {
  PromisedSearchRecord,
  SurfacePromisedSearchRun,
} from './surface-promised-search.types';
import type { TokenLedgerContext, TokenUsageSource } from '@claw/shared-types';
import type { CompareJudgeState, ResearchMode } from '../../../common/enums';
import type { AssembledContext } from './context.types';
import type { CompareJudgeVerdict } from './compare-judge.types';
import type { FileDeliveryEntry } from './file-delivery.types';
import type { ImageMaskRefusalNotice, LlmResponse } from './execution.types';
import type { JudgeReviewPayload } from './judge-referee.types';
import type { MediaGenerationRef } from './media-tools.types';
import type { PluginCallRecord, PluginNotice } from './plugin-tools.types';
import type { ResearchTranscript } from './research-transcript.types';
import type { SurfaceFit } from './surface-long-io.types';
import type { HelperExecution } from './vision-helper.types';
import type { StoredVideoObservations } from './video-memory.types';
import type { StoredImageObservation } from './attachment-memory.types';

export type ParallelModelTarget = {
  provider: string;
  model: string;
};

/** Where one lane stands in its run: its index, how many lanes read at once, and its own fit of the context. */
export type CompareLaneSlot = {
  index: number;
  count: number;
  fit: SurfaceFit | undefined;
  /** The run's facts for finishing a search a lane only promised. */
  searchRun?: SurfacePromisedSearchRun | undefined;
};

export type ParallelModelResponse = {
  provider: string;
  model: string;
  content: string;
  latencyMs: number;
  inputTokens: number | null;
  outputTokens: number | null;
  // Feature 2 — per-model token usage transparency for compare runs.
  tokenEstimated?: boolean;
  tokenSource?: TokenUsageSource;
  tokenContext?: TokenLedgerContext;
  status: 'completed' | 'failed' | 'timeout';
  errorMessage: string | null;
  /** Consensus only: written part by part or continued past a cut, so the synthesis keeps it whole (ADR-231). */
  writtenInFull?: boolean;
  /** Media this lane made with a media tool; stored as `metadata.mediaGenerations`. */
  mediaGenerations?: readonly MediaGenerationRef[];
  /** image-service refused this lane's media request; stored as `metadata.type` `image_mask_refusal`. */
  imageMaskRefusal?: ImageMaskRefusalNotice;
  /** Plugin tools this lane used and the notices of ones that did not run; stored as `metadata.pluginCalls` and `pluginNotices`. */
  pluginCalls?: readonly PluginCallRecord[];
  pluginNotices?: readonly PluginNotice[];
  /** What the provider's own search and code tools did for this lane; stored as `metadata.vendorTools`. */
  vendorToolUnits?: LlmResponse['vendorToolUnits'];
  vendorToolSources?: LlmResponse['vendorToolSources'];
  vendorToolUsage?: LlmResponse['vendorToolUsage'];
  vendorToolEvidence?: LlmResponse['vendorToolEvidence'];
  /** What this lane's model said between tool calls; stored as `metadata.answerSegments`. */
  answerSegments?: readonly string[];
  judgeEnabled?: boolean;
  judgeModel?: string | null;
  judgeDisplayName?: string | null;
  judgeState?: CompareJudgeState;
  judgeErrorState?: CompareJudgeState | null;
  judgeDialogAvailable?: boolean;
  judgeReview?: JudgeReviewPayload | null;
  /** Position of this lane in the run — the key the comparative verdict unshuffles to. */
  compareLaneIndex?: number;
  /** ADR-116 — the one comparative judge verdict for the whole run. Same object on every lane. */
  compareJudge?: CompareJudgeVerdict;
  // Feature 1/2 — judge/critic combined token usage for this compare response.
  judgeInputTokens?: number;
  judgeOutputTokens?: number;
  judgeTokenEstimated?: boolean;
  judgeTokenSource?: TokenUsageSource;
  // Slice A — per-lane file-delivery telemetry. One entry per attached file
  // describing whether it reached this provider+model as extracted text,
  // native image, or was omitted. Mirrored verbatim into the assistant
  // message metadata.fileDelivery JSON for the FE + judge/critic.
  attachmentDelivery?: FileDeliveryEntry[];
  // Helper-vision calls behind this lane's DERIVED_IMAGE_TEXT files. One call
  // per image per turn, so the same execution appears on every lane it served.
  helperExecutions?: HelperExecution[];
  /** Why the model ended; `cancelled` marks a stopped lane. */
  finishReason?: string;
  /** Frame descriptions saved on the lane's message for later turns. */
  videoObservations?: StoredVideoObservations[];
  /** Image descriptions saved on the lane's message for later turns. */
  imageObservations?: StoredImageObservation[];
  /** The lane first only promised a search; whether it then ran. */
  promisedSearch?: PromisedSearchRecord;
  // Shared enricher transcript persisted on every assistant message produced
  // by this lane. Identical across all lanes by construction — the enricher
  // is invoked ONCE before fan-out and the transcript is replayed onto every
  // assistant message so a page refresh shows the same "Used N web sources"
  // badge whichever lane the user is looking at.
  researchTranscript?: ResearchTranscript;
};

export type ParallelJudgeConfig = {
  enabled: boolean;
  model: string | null;
};

// User-selected critic configuration threaded into the JudgeRefereeManager.
// `enabled` requires judgeEnabled to also be true (enforced in the DTO refine).
// `model` is the encoded selection from the FE — either a plain local model
// name or a `PROVIDER:model` cloud-judge string parsed by parseJudgeModel.
export type ParallelCriticConfig = {
  enabled: boolean;
  model: string | null;
};

/** What the comparative judge step needs from a compare run. */
export type CompareJudgeRunInput = {
  userId: string;
  threadId: string;
  parallelGroupId: string;
  /** The lanes' context, research evidence included. */
  context: AssembledContext;
  judgeConfig: ParallelJudgeConfig;
  criticConfig: ParallelCriticConfig;
  fileIds?: string[];
};

export type ParallelResponse = {
  messageId: string;
  threadId: string;
  /** True when the send picked Deep research: the job started, the models answer when its sources are ready. */
  deepResearch?: boolean;
  prompt: string;
  responses: ParallelModelResponse[];
  totalLatencyMs: number;
  completedCount: number;
  failedCount: number;
  judgeEnabled: boolean;
  judgeModel: string | null;
  /** True when the send asked for a file itself (ADR-315): the reply is in the thread, no model ran. */
  fileAnswer?: boolean;
};

// Compare-mode research enricher options surfaced from the DTO down to the
// ParallelExecutionManager so it can call ResearchEnricherManager BEFORE
// assembling the shared context for the parallel lanes.
export type ParallelResearchOptions = {
  mode?: ResearchMode;
  query?: string;
  /**
   * The search provider the user chose in the composer.
   *
   * The field did not exist, and the call site never read
   * `dto.researchProviderId`, so on compare the choice was dropped before it
   * left chat-service — one of two independent places it was being lost.
   */
  providerId?: string;
  /** Raw bearer token (without the "Bearer " prefix). May be empty. */
  userToken: string;
};
