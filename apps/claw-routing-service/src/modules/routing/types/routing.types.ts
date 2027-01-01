import type {
  BillingErrorCode,
  NamedModelNoticePayload,
  RequiredModality,
  RoutingRefusalCode,
  TurnIntentPayload,
} from '@claw/shared-types';
import {
  type ComplexityClass as PrismaComplexityClass,
  type RoutingDecision,
  type RoutingMode,
  type RoutingOutcomeRecord,
  type RoutingPolicy,
  type WorkflowKind,
} from '../../../generated/prisma';
import type { InputJsonValue } from '../../../common/types/database-json.types';
import type { ComplexityClassification } from './complexity.types';
import type { RoutingExplanation } from './explanation.types';
import type { NamedModelSlot } from './named-model-request.types';
import type { PickedModelSubstitute } from './picked-model-substitute.types';
import type { FileManifest } from './file-understanding.types';
import type { PreviousTurnKind, TurnIntentSlot } from './turn-intent.types';
import type { WorkflowAvailability } from '../../workflows/types/live-workflow-selector.types';

export interface RoutingContext {
  message: string;
  /** Written by the named-model step; read by evaluateRoute to attach a notice. */
  namedModelSlot?: NamedModelSlot;
  /** Written by the turn-intent step (ADR-218); read by evaluateRoute to attach `turnIntent`. */
  turnIntentSlot?: TurnIntentSlot;
  /** The files and links of this turn, from `message.created` (file understanding v2). */
  fileManifest?: FileManifest;
  /**
   * What the previous assistant turn produced (chat-service `previousTurnKind`,
   * ADR-218), so "regenerate" re-does that kind. Absent = unknown.
   */
  previousTurnKind?: PreviousTurnKind;
  /** The user handed the work to an app attached to the message: no image, video or file maker. */
  attachedAppTurn?: boolean;
  threadId?: string;
  threadHistory?: string[];
  memory?: string[];
  contextPacks?: string[];
  connectorHealth?: Record<string, boolean>;
  runtimeHealth?: Record<string, boolean>;
  providerLatencyMs?: Record<string, number>;
  providerCircuitOpenUntil?: Record<string, number>;
  localDegradeLatencyMs?: number;
  latencyPenaltyStepMs?: number;
  userMode?: RoutingMode;
  /**
   * The user's plan models as `PROVIDER/model`. Read by the AUTO router so it
   * picks only from what the plan allows, instead of the plan gate replacing
   * its pick afterwards. Ignored when `modelAccessAllowAll` is true.
   */
  allowedModels?: string[];
  allowedCostClasses?: string[];
  modelAccessAllowAll?: boolean;
  /** `PROVIDER/bare-model` keys the sender's plan cannot afford (ADR-350). Applies in every access mode. */
  deniedModels?: string[];
  /** Keys open only because of bought credit (ADR-350): AUTO never offers one. */
  creditUnlockedModels?: string[];
  /**
   * The dearest model, as its OUTPUT price in micro-USD per million tokens, that the plan's free
   * credit requests cover (ADR-162). AUTO leaves out anything dearer. Absent or null = no limit.
   */
  freeModelPriceCap?: number | null;
  forcedModel?: string;
  forcedProvider?: string;
  /**
   * MANUAL_MODEL only: the picked model's registry `supports_tools` is true, so
   * chat-service's tool loop can draw/create media itself and the router must not
   * redirect the turn to an image provider. Resolved by routing.service from the
   * registry; absent/false keeps the redirect.
   */
  pickedModelSupportsTools?: boolean;
  /**
   * The plan allows media generation. `message.created` carries no such signal
   * today, so absent means allowed; only an explicit `false` keeps the redirect.
   */
  planAllowsMedia?: boolean;
  complexity?: ComplexityClassification;
  /**
   * Set by the caller when this request will execute through the Runtime V2
   * agent lane and therefore needs a model that can emit native tool calls.
   *
   * Deliberately an explicit flag rather than a keyword heuristic. The other
   * capability signals are inferred from message text, which is already the
   * least reliable part of routing; whether a run is an agent run is something
   * the caller *knows*, so it should not be re-guessed from prose.
   */
  requiresToolCalling?: boolean;
  /**
   * Multimodal batch 8 — the turn's attachments as chat-service saw them on
   * `message.created`: their mime types, the non-text inputs they need, and
   * the subset chat-service can turn into text for a model that cannot read
   * them. Absent/empty = no attachments, and AUTO ranks exactly as before.
   * Read by the cloud router's candidate ranking (rule 51 item 13).
   */
  attachmentMimeTypes?: string[];
  requiredModalities?: RequiredModality[];
  transformableModalities?: RequiredModality[];
  /**
   * V6 learning evolution (ADR-070) — opaque reference to claw-workspace-
   * service's Workspace. Optional and, today, always undefined: no current
   * caller populates it. When present, calibrateDecision consults a
   * workspace-tier learned prior as a bounded secondary signal on top of the
   * global RouterModelProfile calibration it already applies to every
   * decision — never a replacement for it, never a hard override.
   */
  workspaceId?: string;
  /**
   * The message runs in the Runtime V2 agent lane (the coding agent). Its
   * "create a README.md file" is a tool call inside the agent loop, never a
   * downloadable file job, so file-intent routing must not claim it.
   */
  runtimeV2?: boolean;
  /**
   * Who sent the message this routing decision is for.
   *
   * Present for anything that reached routing through `message.created`, which
   * carries it. It exists so the cloud router can meter its OWN paid inference
   * (U5/U6) against that user's PAYG credit — routing calls real billed models
   * to decide where a message goes, and that spend previously stopped at
   * `router_attempts`.
   *
   * Optional and never inferred. A path with no user genuinely has none, and
   * charging an invented id would be worse than an unmetered internal call.
   */
  userId?: string;
}

export interface RoutingDecisionResult {
  selectedProvider: string;
  selectedModel: string;
  routingMode: RoutingMode;
  confidence: number;
  reasonTags: string[];
  privacyClass: string;
  costClass: string;
  fallbackChain: FallbackEntry[];
  detectedCategory?: string;
  secondaryCategory?: string;
  matchCount?: number;
  estimatedCostPer1M?: number;
  latencySlaMs?: number;
  complexityClass?: ComplexityClassification['class'];
  selectedExecutionPath?: string;
  capabilityMatchScore?: number;
  latencyScore?: number;
  riskScore?: number;
  uncertaintyScore?: number;
  explanation?: RoutingExplanation;
  routingDurationMs?: number;
  routerModel?: string | null;
  // Phase 6 — workflow live wiring. Optional/null preserves the v1 hot
  // path: existing consumers that don't read this field keep working.
  selectedWorkflow?: WorkflowKind | null;
  workflowReason?: string | null;
  workflowAlternatives?: WorkflowAvailability[];
  /**
   * Set only on a FILE_GENERATION decision made outside AUTO, when the user
   * picked the model: that model writes the file's content first, before the
   * admin's FILE_WRITER list (F6, ADR-119). Undefined means "use the list".
   */
  fileWriter?: FallbackEntry;
  /**
   * Set only on a MANUAL_MODEL chat decision: the models chat-service may
   * answer with when the picked one fails (at most two are tried), and the
   * suggestions shown when every one failed. Best first.
   */
  pickedModelSubstitutes?: PickedModelSubstitute[];
  /**
   * Set when the user named a model in the prompt and it was honoured: the
   * request with the directive words ("use nano banana to") removed. This is
   * what the target model receives instead of the user's raw text.
   */
  namedModelPrompt?: string;
  /** Set when the user named a model that could not answer (never a silent fallback). */
  namedModelNotice?: NamedModelNoticePayload;
  /**
   * Set when routing refused the turn because no model on the plan can answer.
   * The decision is then `UNAVAILABLE/NONE` with an empty fallback chain.
   */
  routingRefusalCode?: BillingErrorCode | RoutingRefusalCode;
  /**
   * What this turn asks to be produced (ADR-218): MODEL when the classifier
   * answered, HEURISTIC when keywords decided a generation. Absent = keywords
   * found nothing, and chat-service keeps its legacy behaviour.
   */
  turnIntent?: TurnIntentPayload;
}

export type MultiIntentResult = {
  primary: string;
  secondary: string | null;
  confidence: number;
  matchCount: number;
};

export interface FallbackEntry {
  provider: string;
  model: string;
}

export interface PolicyEvaluationInput {
  context: RoutingContext;
  policies: RoutingPolicy[];
}

export interface PolicyEvaluationResult {
  selectedPolicy: RoutingPolicy | null;
  decision: RoutingDecisionResult;
}

export interface CreatePolicyData {
  name: string;
  routingMode: RoutingMode;
  priority: number;
  config: InputJsonValue;
  isActive?: boolean;
}

export interface UpdatePolicyData {
  name?: string;
  routingMode?: RoutingMode;
  priority?: number;
  config?: InputJsonValue;
  isActive?: boolean;
}

export interface PolicyFilters {
  routingMode?: RoutingMode;
  isActive?: boolean;
}

export interface CreateDecisionData {
  messageId?: string;
  threadId: string;
  /** The sender, kept so account deletion can find this row. Absent when the event carried none. */
  userId?: string;
  messageContent?: string;
  selectedProvider: string;
  selectedModel: string;
  routingMode: RoutingMode;
  confidence?: number;
  reasonTags: string[];
  privacyClass?: string;
  costClass?: string;
  fallbackProvider?: string;
  fallbackModel?: string;
  complexityClass?: PrismaComplexityClass;
  detectedCategory?: string;
  secondaryCategory?: string;
  matchCount?: number;
  selectedExecutionPath?: string;
  routeRoadmap?: InputJsonValue;
  modelInventorySnapshot?: InputJsonValue;
  connectorHealthSnapshot?: InputJsonValue;
  capabilityMatchScore?: number;
  latencyScore?: number;
  riskScore?: number;
  uncertaintyScore?: number;
  explanation?: InputJsonValue;
  routingDurationMs?: number;
  // Phase 6 — workflow live wiring. Nullable; v1 hot path unaffected.
  selectedWorkflow?: WorkflowKind | null;
  workflowReason?: string | null;
}

export type OllamaGenerateResponse = {
  response: string;
  model: string;
  done: boolean;
};

export type OllamaRouterDecision = {
  provider: string;
  model: string;
  confidence: number;
  reason: string;
  routerModel?: string;
};

export interface RouterDecisionSnapshot {
  provider: string;
  model: string;
  reason: string;
}

export interface HeuristicState {
  localHealthy: boolean;
  messageLength: number;
  complexity: ComplexityClassification | undefined;
  canPreferGenericLocal: boolean;
  cloudPriority: FallbackEntry[];
  bestAvailable: FallbackEntry | null;
  localLikelySlow: boolean;
}

export type ModeHandler = (
  ctx: RoutingContext,
) => Promise<RoutingDecisionResult> | RoutingDecisionResult;

/**
 * A `RoutingDecision` with its (at most one, per the unique constraint)
 * `RoutingOutcomeRecord` included — used by shadow/replay evaluation to read
 * the legacy judge/critic signal without a second round trip.
 */
export type RoutingDecisionWithOutcomes = RoutingDecision & { outcomes: RoutingOutcomeRecord[] };

export type { RoutingDecision, RoutingPolicy, RoutingMode };
export type { ComplexityClassification } from './complexity.types';
export type { RoutingExplanation, ExplanationFactor, RejectedEntry } from './explanation.types';

/** The `message.routed` fields present only when a decision carries them. */
export type OptionalRoutedFields = Pick<
  RoutingDecisionResult,
  | 'fileWriter'
  | 'pickedModelSubstitutes'
  | 'namedModelPrompt'
  | 'namedModelNotice'
  | 'turnIntent'
  | 'routingRefusalCode'
>;

/** The plan a `message.created` carries, as the plan gate reads it. */
export interface PlanGateFields {
  modelAccessMode: string | undefined;
  allowedCostClasses: string[] | undefined;
  allowedModels: string[];
  deniedModels?: string[];
  /** Models that are open only because of the sender's bought credit (ADR-350). */
  creditUnlockedModels?: string[];
}

/** What a `message.created` says about a manual pick. */
export interface ManualPickFields {
  routingMode: string | undefined;
  forcedProvider: string | undefined;
  forcedModel: string | undefined;
}
