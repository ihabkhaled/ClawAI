import { Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { RabbitMQService, StructuredLogger } from '@claw/shared-rabbitmq';
import { EventPattern, LogLevel, ModelCostClass } from '@claw/shared-types';
import { mediaPriceConnector } from '@claw/shared-utilities';
import { AppConfig } from '../../../app/config/app.config';
import {
  type ComplexityClass as PrismaComplexityClass,
  RouterProvider,
  RoutingMode,
} from '../../../generated/prisma';
import type { InputJsonValue } from '../../../common/types/database-json.types';
import { EntityNotFoundException } from '../../../common/errors';
import { type PaginatedResult } from '../../../common/types';
import { buildInterServiceAuthHeader, httpRequest, toInputJson } from '../../../common/utilities';
import { RoutingPoliciesRepository } from '../repositories/routing-policies.repository';
import { RoutingDecisionsRepository } from '../repositories/routing-decisions.repository';
import { RoutingManager } from '../managers/routing.manager';
import { ReplayManager } from '../managers/replay.manager';
import { RouterShadowEvaluationManager } from '../managers/router-shadow-evaluation.manager';
import { PickedModelSubstituteManager } from '../managers/picked-model-substitute.manager';
import { AdaptiveLearningManager } from '../managers/adaptive-learning.manager';
import { PromptBuilderManager } from '../managers/prompt-builder.manager';
import { RouterEducationManager } from '../managers/router-education.manager';
import { LlamacppHealthManager } from '../managers/llamacpp-health.manager';
import { AIRoutePlannerManager } from '../../intelligence/managers/ai-route-planner.manager';
import { SemanticIntentAnalyzerManager } from '../../intelligence/managers/semantic-intent-analyzer.manager';
import { AI_ROUTE_PLANNER_MAX_CANDIDATES_IN_PROMPT } from '../../intelligence/constants/ai-route-planner.constants';
import { RouterModelRegistryRepository } from '../../router-models/repositories/router-model-registry.repository';
import { resolveRouterModel } from '../../intelligence/utilities/router-model-resolver.utility';
import { detectHighRisk } from '../utilities/high-risk-detector.utility';
import {
  orderCandidatesForPrompt,
  toPlannerCandidate,
} from '../utilities/planner-candidate.utility';
import {
  applyPlanModelGate,
  isCapabilityRoute,
  isPictureRoute,
  isUnrestrictedPlanMode,
  isUserPick,
  mustHonourPlan,
  planContextOf,
} from '../utilities/plan-model-gate.utility';
import { buildPlanRefusalDecision } from '../utilities/plan-unsatisfied-decision.utility';
import { PlanUnsatisfiedDecisionManager } from '../managers/plan-unsatisfied-decision.manager';
import { applyFreeModelPriceGuard } from '../utilities/free-model-price-guard.utility';
import { ModelOutputPriceService } from './model-output-price.service';
import { ModelCostService } from '../../router-models/services/model-cost.service';
import type {
  AIRoutePlannerInput,
  PlannerCandidate,
} from '../../intelligence/types/ai-route-plan.types';
import type {
  SemanticIntentAnalysis,
  SemanticIntentAnalyzerInput,
} from '../../intelligence/types/semantic-intent-analysis.types';
import { LiveWorkflowSelectorManager } from '../../workflows/managers/live-workflow-selector.manager';
import { LLAMACPP_RUNTIME } from '../constants/llamacpp.constants';
import {
  CONNECTOR_HEALTH_REHYDRATE_INTERVAL_MS,
  IMAGE_PROVIDER_LOCAL,
  LOCAL_PROVIDER,
} from '../constants/routing.constants';
import { type CreatePolicyDto } from '../dto/create-policy.dto';
import { type ReplayRoutingDto } from '../dto/replay-routing.dto';
import { type UpdatePolicyDto } from '../dto/update-policy.dto';
import { type ListPoliciesQueryDto } from '../dto/list-policies-query.dto';
import { type EvaluateRouteDto } from '../dto/evaluate-route.dto';
import {
  type ManualPickFields,
  type OptionalRoutedFields,
  type PlanGateFields,
  type RoutingContext,
  type RoutingDecision,
  type RoutingDecisionResult,
  type RoutingPolicy,
} from '../types/routing.types';
import { type ReplayBatchResult, type ReplayFilters } from '../types/replay.types';
import type {
  ExportBundle,
  PromotedTestFixture,
  ReplayCaseDetail,
  ReplayRunSummary,
  RunComparisonResult,
} from '../types/replay-run.types';
import type {
  LegacyVsCloudBatchResult,
  LegacyVsCloudComparison,
} from '../types/legacy-cloud-comparison.types';
import type { ProviderFailureStat, RecentFallback, RecoveryStats } from '../types/recovery.types';
import type { AdaptiveLearningInsights } from '../types/adaptive-learning.types';
import type {
  RouterFeedbackPolarity,
  RouterModelProfileRecord,
  RouterTopicProfileRecord,
  RoutingEducationSnapshot,
} from '../types/routing-education.types';
import { parseAttachmentModality } from '../utilities/attachment-modality.utility';
import { parseFileManifest } from '../utilities/file-manifest.utility';
import { readPriceCap, readText, readTextList } from '../utilities/message-created-fields.utility';
import { parsePreviousTurnKind } from '../utilities/turn-intent.utility';
import { mustStayOnPremise } from '../utilities/local-only-routing.utility';

@Injectable()
export class RoutingService implements OnModuleInit {
  private readonly logger = new Logger(RoutingService.name);
  private readonly structuredLogger: StructuredLogger;
  private readonly connectorHealthCache = new Map<string, boolean>();
  private lastConnectorHealthAttemptMs = 0;
  private readonly runtimeHealthCache = new Map<string, boolean>();
  private readonly providerLatencyCache = new Map<string, number>();
  private readonly providerSlowStreakCache = new Map<string, number>();
  private readonly providerCircuitOpenUntilCache = new Map<string, number>();

  constructor(
    private readonly policiesRepository: RoutingPoliciesRepository,
    private readonly decisionsRepository: RoutingDecisionsRepository,
    private readonly routingManager: RoutingManager,
    private readonly replayManager: ReplayManager,
    private readonly shadowEvaluationManager: RouterShadowEvaluationManager,
    private readonly adaptiveLearningManager: AdaptiveLearningManager,
    private readonly routerEducationManager: RouterEducationManager,
    private readonly rabbitMQService: RabbitMQService,
    private readonly promptBuilder: PromptBuilderManager,
    private readonly llamacppHealth: LlamacppHealthManager,
    private readonly semanticAnalyzer: SemanticIntentAnalyzerManager,
    private readonly aiRoutePlanner: AIRoutePlannerManager,
    private readonly liveWorkflowSelector: LiveWorkflowSelectorManager,
    private readonly modelRegistry: RouterModelRegistryRepository,
    // Optional: without it a picked model keeps its old single-candidate
    // behaviour (no substitutes on message.routed).
    @Optional() private readonly pickedModelSubstitutes?: PickedModelSubstituteManager,
    // Optional: without it the free plan's price limit is not applied to AUTO decisions.
    @Optional() private readonly modelPrices?: ModelOutputPriceService,
    @Optional() private readonly modelCosts?: ModelCostService,
    // Optional: without it an unsatisfiable plan is refused, with no substitute.
    @Optional() private readonly planUnsatisfied?: PlanUnsatisfiedDecisionManager,
  ) {
    this.structuredLogger = new StructuredLogger(
      this.rabbitMQService,
      'routing-service',
      EventPattern.LOG_SERVER,
      RoutingService.name,
    );
  }

  async onModuleInit(): Promise<void> {
    await this.subscribeToEvents();
    await this.hydrateConnectorHealth();
  }

  /**
   * Refreshes the cache when it is empty.
   *
   * Health was hydrated exactly once, at boot. If the connector service was
   * still starting, or briefly unreachable, the cache stayed empty for the
   * whole life of the process — and every routing decision after that answered
   * "no reachable execution model" while healthy connectors sat unused. A cold
   * cache now heals itself on the next request instead of poisoning all of
   * them, rate-limited so a genuinely down connector service is not hammered.
   */
  private async ensureConnectorHealthHydrated(): Promise<void> {
    if (this.connectorHealthCache.size > 0) return;
    const now = Date.now();
    if (now - this.lastConnectorHealthAttemptMs < CONNECTOR_HEALTH_REHYDRATE_INTERVAL_MS) return;
    this.lastConnectorHealthAttemptMs = now;
    await this.hydrateConnectorHealth();
  }

  private async hydrateConnectorHealth(): Promise<void> {
    try {
      // Read config inside the guard. This runs on the request path now, not
      // only at boot, so a missing or invalid configuration must degrade to
      // "no health data" — which is attemptable — rather than throw out of
      // routing entirely.
      const url = `${AppConfig.get().CONNECTOR_SERVICE_URL}/api/v1/internal/connectors/health-snapshot`;
      const response = await httpRequest<{
        connectors: Array<{ provider: string; status: string }>;
      }>({
        url,
        method: 'GET',
        // The internal snapshot requires the service token (rules/68, 2026-11-27).
        headers: { Authorization: buildInterServiceAuthHeader() },
        timeoutMs: 5000,
      });
      if (!response.ok) {
        this.logger.warn(`hydrateConnectorHealth: snapshot returned ${String(response.status)}`);
        return;
      }
      for (const connector of response.data.connectors) {
        this.connectorHealthCache.set(connector.provider, connector.status === 'HEALTHY');
      }
      this.logger.log(
        `hydrateConnectorHealth: loaded ${String(response.data.connectors.length)} cloud connector states`,
      );
    } catch (error) {
      this.logger.warn(`hydrateConnectorHealth: unavailable — ${(error as Error).message}`);
    }
  }

  async createPolicy(dto: CreatePolicyDto): Promise<RoutingPolicy> {
    this.logger.log(
      `createPolicy: creating policy "${dto.name}" mode=${dto.routingMode} priority=${String(dto.priority)}`,
    );
    return this.policiesRepository.create({
      name: dto.name,
      routingMode: dto.routingMode,
      priority: dto.priority,
      config: dto.config as InputJsonValue,
    });
  }

  async getPolicies(query: ListPoliciesQueryDto): Promise<PaginatedResult<RoutingPolicy>> {
    const filters = {
      routingMode: query.routingMode,
      isActive: query.isActive,
    };

    const [policies, total] = await Promise.all([
      this.policiesRepository.findAll(filters, query.page, query.limit),
      this.policiesRepository.countAll(filters),
    ]);

    return {
      data: policies,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async getPolicy(id: string): Promise<RoutingPolicy> {
    const policy = await this.policiesRepository.findById(id);
    if (!policy) {
      throw new EntityNotFoundException('RoutingPolicy', id);
    }
    return policy;
  }

  async updatePolicy(id: string, dto: UpdatePolicyDto): Promise<RoutingPolicy> {
    const policy = await this.policiesRepository.findById(id);
    if (!policy) {
      throw new EntityNotFoundException('RoutingPolicy', id);
    }
    const updateData = {
      ...dto,
      config: dto.config ? (dto.config as InputJsonValue) : undefined,
    };
    return this.policiesRepository.update(id, updateData);
  }

  async deletePolicy(id: string): Promise<RoutingPolicy> {
    const policy = await this.policiesRepository.findById(id);
    if (!policy) {
      throw new EntityNotFoundException('RoutingPolicy', id);
    }
    return this.policiesRepository.delete(id);
  }

  async evaluateRoute(dto: EvaluateRouteDto): Promise<RoutingDecisionResult> {
    const config = this.getRuntimeRoutingConfig();
    this.logger.log(
      `evaluateRoute: evaluating route for thread ${dto.threadId ?? 'none'} mode=${dto.routingMode ?? 'AUTO'}`,
    );
    await this.ensureConnectorHealthHydrated();
    this.runtimeHealthCache.set(LLAMACPP_RUNTIME, this.llamacppHealth.isFrontierAvailable());
    const context: RoutingContext = {
      message: dto.messageContent,
      threadId: dto.threadId,
      userMode: dto.routingMode as RoutingMode | undefined,
      forcedModel: dto.forcedModel,
      forcedProvider: dto.forcedProvider,
      connectorHealth: Object.fromEntries(this.connectorHealthCache),
      runtimeHealth: Object.fromEntries(this.runtimeHealthCache),
      providerLatencyMs: Object.fromEntries(this.providerLatencyCache),
      providerCircuitOpenUntil: this.getActiveProviderCircuits(),
      localDegradeLatencyMs: config.localDegradeLatencyMs,
      latencyPenaltyStepMs: config.latencyPenaltyStepMs,
      requiresToolCalling: dto.requiresToolCalling,
      previousTurnKind: dto.previousTurnKind,
    };

    const rawDecision = await this.routingManager.evaluateRoute(context);
    const calibrated = await this.routerEducationManager.calibrateDecision(rawDecision, context);
    const withWorkflow = this.attachWorkflowSelection(
      calibrated.decision,
      dto.messageContent,
      (dto.routingMode as RoutingMode | undefined) ?? calibrated.decision.routingMode,
      false,
    );
    return withWorkflow;
  }

  // Phase 8 UI transparency — fetches a single decision row by id for the
  // FE detail drawer. The drawer renders semanticAnalysis, candidates,
  // health snapshot, etc. — all already persisted columns.
  async getDecisionDetail(id: string): Promise<RoutingDecision> {
    const decision = await this.decisionsRepository.findById(id);
    if (!decision) {
      throw new EntityNotFoundException('RoutingDecision', id);
    }
    return decision;
  }

  async getDecisions(
    threadId: string,
    page: number,
    limit: number,
  ): Promise<PaginatedResult<RoutingDecision>> {
    const [decisions, total] = await Promise.all([
      this.decisionsRepository.findByThreadId(threadId, page, limit),
      this.decisionsRepository.countByThreadId(threadId),
    ]);

    return {
      data: decisions,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async replayRouting(dto: ReplayRoutingDto): Promise<ReplayBatchResult> {
    return this.replayManager.replayDecisions(dto);
  }

  async getReplayRuns(page: number, limit: number): Promise<PaginatedResult<ReplayRunSummary>> {
    const [runs, total] = await Promise.all([
      this.replayManager.getRunSummaries(page, limit),
      this.replayManager.countRuns(),
    ]);
    return { data: runs, meta: { total, page, limit, totalPages: Math.ceil(total / limit) } };
  }

  async getReplayRunCases(runId: string): Promise<ReplayCaseDetail[]> {
    return this.replayManager.getRunCases(runId);
  }

  async getSuspiciousCases(runId: string): Promise<ReplayCaseDetail[]> {
    return this.replayManager.getSuspiciousCases(runId);
  }

  async reviewCase(
    caseId: string,
    isConfirmedRegression: boolean,
    reviewNotes: string | undefined,
  ): Promise<ReplayCaseDetail> {
    return this.replayManager.reviewCase(caseId, isConfirmedRegression, reviewNotes);
  }

  async exportReplayRun(runId: string): Promise<ExportBundle> {
    return this.replayManager.buildExportBundle(runId);
  }

  async promoteCase(caseId: string): Promise<PromotedTestFixture> {
    return this.replayManager.promoteCase(caseId);
  }

  async compareRuns(runId1: string, runId2: string): Promise<RunComparisonResult> {
    return this.replayManager.compareRuns(runId1, runId2);
  }

  // V4 Learning Evolution — shadow-replays one historical decision through
  // CloudRouterManager and reports how it compares to what actually served
  // the user. Never affects the served decision.
  async compareLegacyVsCloud(decisionId: string): Promise<LegacyVsCloudComparison> {
    return this.shadowEvaluationManager.compareLegacyVsCloud(decisionId);
  }

  async compareLegacyVsCloudBatch(filters: ReplayFilters): Promise<LegacyVsCloudBatchResult> {
    return this.shadowEvaluationManager.compareLegacyVsCloudBatch(filters);
  }

  async getAdaptiveInsights(windowDays: number): Promise<AdaptiveLearningInsights> {
    return this.adaptiveLearningManager.computeInsights(windowDays);
  }

  async getRoutingEducationSnapshot(): Promise<RoutingEducationSnapshot | null> {
    return this.routerEducationManager.getLatestSnapshot();
  }

  async getModelProfiles(taskFamily?: string, limit = 25): Promise<RouterModelProfileRecord[]> {
    return this.routerEducationManager.listModelProfiles(taskFamily, limit);
  }

  async getTopicProfiles(taskFamily?: string, limit = 25): Promise<RouterTopicProfileRecord[]> {
    return this.routerEducationManager.listTopicProfiles(taskFamily, limit);
  }

  async getRecoveryStats(limit: number): Promise<RecoveryStats> {
    const raw = await this.decisionsRepository.getRecoveryStats(limit);
    const fallbackRate = raw.total > 0 ? raw.withFallback / raw.total : 0;

    const providerStats: ProviderFailureStat[] = raw.providerCounts.map((pc) => ({
      provider: pc.selectedProvider,
      fallbackCount: pc._count.selectedProvider,
      totalCount: raw.total,
      fallbackRate: raw.total > 0 ? pc._count.selectedProvider / raw.total : 0,
    }));

    const recentFallbacks: RecentFallback[] = raw.recent.map((r) => ({
      id: r.id,
      createdAt: r.createdAt,
      selectedProvider: r.selectedProvider,
      selectedModel: r.selectedModel,
      fallbackProvider: r.fallbackProvider,
      fallbackModel: r.fallbackModel,
      routingMode: r.routingMode,
    }));

    return {
      totalDecisions: raw.total,
      totalWithFallback: raw.withFallback,
      fallbackRate,
      providerStats,
      recentFallbacks,
    };
  }

  private async subscribeToEvents(): Promise<void> {
    await this.rabbitMQService.subscribe(EventPattern.MESSAGE_CREATED, async (data: unknown) => {
      await this.handleMessageCreated(data);
    });

    await this.rabbitMQService.subscribe(
      EventPattern.CONNECTOR_HEALTH_CHECKED,
      async (data: unknown) => {
        this.handleConnectorHealthChecked(data);
      },
    );

    await this.rabbitMQService.subscribe(EventPattern.CONNECTOR_SYNCED, async (data: unknown) => {
      this.handleConnectorSynced(data);
    });

    await this.rabbitMQService.subscribe(EventPattern.MODEL_PULLED, async () => {
      this.handleModelChanged('model.pulled');
    });

    await this.rabbitMQService.subscribe(EventPattern.MODEL_DELETED, async () => {
      this.handleModelChanged('model.deleted');
    });

    await this.rabbitMQService.subscribe(EventPattern.MESSAGE_COMPLETED, async (data: unknown) => {
      this.handleMessageCompleted(data);
    });

    await this.rabbitMQService.subscribe('message.feedback_set', async (data: unknown) => {
      await this.handleMessageFeedbackSet(data);
    });

    await this.rabbitMQService.subscribe(EventPattern.LLAMACPP_MODEL_LOADED, async () => {
      this.handleLlamacppRuntimeChanged('llamacpp.model.loaded', true);
    });

    await this.rabbitMQService.subscribe(EventPattern.LLAMACPP_MODEL_UNLOADED, async () => {
      this.handleLlamacppRuntimeChanged('llamacpp.model.unloaded', false);
    });

    await this.rabbitMQService.subscribe(EventPattern.LLAMACPP_MODEL_CRASHED, async () => {
      this.handleLlamacppRuntimeChanged('llamacpp.model.crashed', false);
    });

    this.logger.log('Subscribed to routing events');
  }

  private handleLlamacppRuntimeChanged(event: string, healthy: boolean): void {
    this.logger.log(`handleLlamacppRuntimeChanged: ${event} healthy=${String(healthy)}`);
    this.runtimeHealthCache.set(LLAMACPP_RUNTIME, healthy);
    this.promptBuilder.invalidateCache();
  }

  private async handleMessageCreated(data: unknown): Promise<void> {
    const payload = data as Record<string, unknown>;
    const parsed = this.parseMessageCreatedPayload(payload);
    if (!parsed) {
      return;
    }
    if (!parsed.messageId) {
      this.logger.warn(`Received message.created without messageId for thread=${parsed.threadId}`);
      return;
    }

    const {
      messageId,
      threadId,
      content,
      forcedModel,
      allowedModels,
      modelAccessMode,
      freeModelPriceCap,
    } = parsed;

    this.logMessageCreatedConsumed(messageId, threadId);
    const { context, decisionWithWorkflow } = await this.evaluateMessageRoute(parsed, payload);
    const gatedDecision = await this.applyPlanAccessGate(decisionWithWorkflow, context, {
      modelAccessMode,
      allowedCostClasses: parsed.allowedCostClasses,
      allowedModels,
      deniedModels: parsed.deniedModels,
      creditUnlockedModels: parsed.creditUnlockedModels,
    });

    // ADR-162: an AUTO choice for a free plan leaves out models above its price limit.
    // A manually selected model is checked when auth-service reserves the request.
    const priced = await this.applyFreePriceLimit(gatedDecision, forcedModel, freeModelPriceCap);
    await this.publishRoutedDecision(
      priced,
      context,
      messageId,
      threadId,
      content,
      parsed.requestedAt,
    );
  }

  /** MANUAL_MODEL only: whether the picked model's registry row says it supports tools. */
  private async pickedModelSupportsTools({
    routingMode,
    forcedProvider,
    forcedModel,
  }: ManualPickFields): Promise<boolean> {
    if (routingMode !== 'MANUAL_MODEL' || !forcedModel || !forcedProvider) return false;
    try {
      const record = await this.modelRegistry.findByProviderAndModelKey(
        forcedProvider.toUpperCase(),
        forcedModel.replace(/^models\//u, ''),
      );
      return record?.supportsTools === true;
    } catch (error) {
      this.logger.warn(
        `pickedModelSupportsTools: registry read failed - ${(error as Error).message}`,
      );
      return false;
    }
  }

  private async evaluateMessageRoute(
    parsed: NonNullable<ReturnType<RoutingService['parseMessageCreatedPayload']>>,
    payload: Record<string, unknown>,
  ): Promise<{ context: RoutingContext; decisionWithWorkflow: RoutingDecisionResult }> {
    const {
      content,
      threadId,
      routingMode,
      forcedProvider,
      forcedModel,
      userId,
      freeModelPriceCap,
      runtimeV2,
    } = parsed;
    const attachments = parseAttachmentModality(payload);
    const context: RoutingContext = {
      ...this.buildRoutingContext(
        content,
        threadId,
        routingMode,
        forcedProvider,
        forcedModel,
        userId,
      ),
      ...planContextOf(parsed),
      freeModelPriceCap,
      runtimeV2,
      // ADR-218: what the previous assistant turn produced, so "regenerate"
      // re-does that kind. Unknown values read as absent (older publisher).
      previousTurnKind: parsePreviousTurnKind(payload['previousTurnKind']),
      fileManifest: parseFileManifest(payload['fileManifest']),
      attachedAppTurn: payload['attachedAppTurn'] === true,
      pickedModelSupportsTools: await this.pickedModelSupportsTools(parsed),
      ...attachments,
    };
    const rawDecision = await this.routingManager.evaluateRoute(context);
    const calibrated = await this.routerEducationManager.calibrateDecision(rawDecision, context);
    const decisionWithWorkflow = this.attachWorkflowSelection(
      calibrated.decision,
      content,
      routingMode ?? calibrated.decision.routingMode,
      runtimeV2,
      attachments.attachmentMimeTypes,
    );
    return { context, decisionWithWorkflow };
  }

  private async publishRoutedDecision(
    decision: RoutingDecisionResult,
    context: RoutingContext,
    messageId: string,
    threadId: string,
    content: string,
    requestedAt: string | undefined,
  ): Promise<void> {
    const substitutes = (await this.pickedModelSubstitutes?.resolve(decision, context)) ?? [];
    const selected =
      substitutes.length === 0 ? decision : { ...decision, pickedModelSubstitutes: substitutes };
    await this.storeAndPublishDecision(
      messageId,
      threadId,
      content,
      selected,
      context.userId,
      requestedAt,
    );
  }

  private async applyPlanAccessGate(
    decision: RoutingDecisionResult,
    context: RoutingContext,
    plan: PlanGateFields,
  ): Promise<RoutingDecisionResult> {
    // Neither route names a model: image-service gates a video, chat-service gates who writes a file.
    if (isCapabilityRoute(decision.selectedProvider)) return decision;
    if (!isPictureRoute(decision.selectedProvider) || isUserPick(decision, context)) {
      return this.gateByPlan(decision, context, plan);
    }
    // Routing chose the picture model, whatever the mode of the turn says: nobody checked it at send.
    const gated = await this.gateByPlan(
      { ...decision, routingMode: RoutingMode.AUTO },
      context,
      plan,
    );
    return { ...gated, routingMode: decision.routingMode };
  }

  private async gateByPlan(
    decision: RoutingDecisionResult,
    context: RoutingContext,
    {
      modelAccessMode,
      allowedCostClasses,
      allowedModels,
      deniedModels,
      creditUnlockedModels,
    }: PlanGateFields,
  ): Promise<RoutingDecisionResult> {
    const costClasses =
      modelAccessMode === 'ALLOW_COST_CLASSES'
        ? await this.loadKnownCostClasses(
            [decision, ...(decision.fallbackChain ?? [])].map((candidate) => ({
              provider:
                'selectedProvider' in candidate ? candidate.selectedProvider : candidate.provider,
              model: 'selectedModel' in candidate ? candidate.selectedModel : candidate.model,
            })),
          )
        : new Map<string, string>();
    // Restricted plan modes never authorize models outside their explicit policy.
    const gate = applyPlanModelGate(
      decision,
      allowedModels,
      isUnrestrictedPlanMode(modelAccessMode),
      modelAccessMode === 'ALLOW_COST_CLASSES' ? allowedCostClasses : undefined,
      (provider, model) => costClasses.get(`${provider}/${model}`),
      deniedModels,
      creditUnlockedModels,
    );
    if (gate.excludedCandidates > 0) {
      this.logger.log(
        `planModelGate: excluded=${String(gate.excludedCandidates)} outcome=${gate.outcome}`,
      );
    }
    if (gate.outcome === 'promoted') {
      this.logger.warn(
        `planModelGate: promoted ${gate.decision.selectedProvider}/${gate.decision.selectedModel} (primary was off-plan)`,
      );
    }

    const offPlan =
      gate.outcome === 'unsatisfiable' &&
      mustHonourPlan(decision, modelAccessMode, allowedModels, deniedModels, creditUnlockedModels);
    return offPlan ? this.replaceOffPlanDecision(gate.decision, context) : gate.decision;
  }

  /** The plan allows none of the candidates: another eligible model, or an honest refusal. */
  private async replaceOffPlanDecision(
    decision: RoutingDecisionResult,
    context: RoutingContext,
  ): Promise<RoutingDecisionResult> {
    // A chat model cannot stand in for a picture model.
    const substitute = isPictureRoute(decision.selectedProvider)
      ? undefined
      : await this.planUnsatisfied?.resolve(decision, context);
    const replaced = substitute ?? buildPlanRefusalDecision(decision);
    this.logger.warn(
      `planModelGate: off-plan ${decision.selectedProvider}/${decision.selectedModel} replaced by ` +
        `${replaced.selectedProvider}/${replaced.selectedModel} refusal=${replaced.routingRefusalCode ?? 'none'}`,
    );
    return replaced;
  }

  private async applyFreePriceLimit(
    decision: RoutingDecisionResult,
    forcedModel: string | undefined,
    freeModelPriceCap: number | null,
  ): Promise<RoutingDecisionResult> {
    if (forcedModel !== undefined || freeModelPriceCap === null || this.modelPrices === undefined) {
      return decision;
    }
    const isAboveCap = await this.modelPrices.buildChecker(freeModelPriceCap);
    const guarded = applyFreeModelPriceGuard(decision, isAboveCap);
    if (guarded.excludedCandidates > 0) {
      this.logger.log(
        `freeModelPriceGuard: excluded=${String(guarded.excludedCandidates)} promoted=${String(guarded.promoted)}`,
      );
    }
    return guarded.decision;
  }

  private parseMessageCreatedPayload(payload: Record<string, unknown>): {
    messageId: string | undefined;
    threadId: string;
    userId: string | undefined;
    content: string;
    routingMode: RoutingMode | undefined;
    forcedProvider: string | undefined;
    forcedModel: string | undefined;
    allowedModels: string[];
    allowedCostClasses: string[];
    deniedModels: string[];
    creditUnlockedModels: string[];
    modelAccessMode: string | undefined;
    freeModelPriceCap: number | null;
    runtimeV2: boolean;
    requestedAt: string | undefined;
  } | null {
    const threadId = payload['threadId'] as string | undefined;
    const content = payload['content'] as string | undefined;

    if (!threadId || !content) {
      this.logger.warn('Received message.created with missing threadId or content');
      return null;
    }

    const allowedModels = readTextList(payload['allowedModels']);
    // ALLOW_ALL plans and administrators send an empty allowedModels list on
    // purpose, as a fast path. Every other plan with an empty list grants
    // nothing. Only the mode can tell those apart, so it travels with the
    // event. A payload without it is treated as restricted: an older publisher
    // must not silently widen access.
    const modelAccessMode =
      typeof payload['modelAccessMode'] === 'string' ? payload['modelAccessMode'] : undefined;
    const allowedCostClasses = readTextList(payload['allowedCostClasses']);

    return {
      messageId: payload['messageId'] as string | undefined,
      threadId,
      // chat-service has always put this on the event; routing simply threw it
      // away here. It is what lets the cloud router meter its own paid
      // inference against the sender's PAYG credit (U5/U6). Left undefined
      // rather than defaulted: no user is a real state, and a wrong user is a
      // billing incident.
      userId: typeof payload['userId'] === 'string' ? payload['userId'] : undefined,
      content,
      routingMode: payload['routingMode'] as RoutingMode | undefined,
      forcedProvider: payload['forcedProvider'] as string | undefined,
      forcedModel: payload['forcedModel'] as string | undefined,
      allowedModels,
      allowedCostClasses,
      deniedModels: readTextList(payload['deniedModels']),
      creditUnlockedModels: readTextList(payload['creditUnlockedModels']),
      modelAccessMode,
      freeModelPriceCap: readPriceCap(payload['freeModelPriceCap']),
      runtimeV2: payload['runtimeV2'] === true,
      // The moment the sender published THIS request. A redelivery of the same event carries the same stamp; a
      // Regenerate or an edit publishes a new event and so a new one. It rides on message.routed (F3).
      requestedAt: readText(payload['timestamp']),
    };
  }

  private async loadKnownCostClasses(
    candidates: Array<{ provider: string; model: string }>,
  ): Promise<Map<string, string>> {
    const result = new Map<string, string>();
    if (!this.modelCosts) return result;
    await Promise.all(
      candidates.map(async ({ provider, model }) => {
        // Pictures drawn on the operator's own hardware have no price row and are never metered.
        // A local pick is priced under its catalog provider, as the candidate path does, and a picture
        // model under its connector.
        const costClass =
          provider === IMAGE_PROVIDER_LOCAL
            ? ModelCostClass.FREE
            : await this.modelCosts?.getKnownCostClass(
                provider === LOCAL_PROVIDER ? RouterProvider.OLLAMA : mediaPriceConnector(provider),
                model,
              );
        if (costClass !== undefined) result.set(`${provider}/${model}`, costClass);
      }),
    );
    return result;
  }

  private logMessageCreatedConsumed(messageId: string | undefined, threadId: string): void {
    this.structuredLogger.logAction({
      level: LogLevel.INFO,
      message: `Consumed message.created for thread ${threadId}`,
      action: 'message_created_consumed',
      service: RoutingService.name,
      messageId: messageId ?? undefined,
      threadId,
    });
  }

  private buildRoutingContext(
    content: string,
    threadId: string,
    routingMode: RoutingMode | undefined,
    forcedProvider: string | undefined,
    forcedModel: string | undefined,
    userId: string | undefined,
  ): RoutingContext {
    const config = this.getRuntimeRoutingConfig();
    this.runtimeHealthCache.set(LLAMACPP_RUNTIME, this.llamacppHealth.isFrontierAvailable());
    return {
      message: content,
      threadId,
      userId,
      userMode: routingMode,
      forcedProvider,
      forcedModel,
      connectorHealth: Object.fromEntries(this.connectorHealthCache),
      runtimeHealth: Object.fromEntries(this.runtimeHealthCache),
      providerLatencyMs: Object.fromEntries(this.providerLatencyCache),
      providerCircuitOpenUntil: this.getActiveProviderCircuits(),
      localDegradeLatencyMs: config.localDegradeLatencyMs,
      latencyPenaltyStepMs: config.latencyPenaltyStepMs,
    };
  }

  // Phase 6 — wraps the routing decision with a live workflow selection.
  // Pure / cheap; the heavy lift is in the keyword regex which matchKeyword
  // already caches. Safe to call on every routing decision.
  private attachWorkflowSelection(
    decision: RoutingDecisionResult,
    message: string,
    routingMode: RoutingMode,
    runtimeV2: boolean,
    attachmentMimeTypes: string[] = [],
  ): RoutingDecisionResult {
    try {
      const selection = this.liveWorkflowSelector.selectWorkflow({
        message,
        routingMode,
        runtimeV2,
        semanticIntent: null,
        keywordSignals: [],
        attachmentMimeTypes,
      });
      return {
        ...decision,
        selectedWorkflow: selection.kind,
        workflowReason: selection.reason,
        workflowAlternatives: selection.alternatives,
      };
    } catch (error) {
      // Workflow selection is additive — failing here must NEVER block
      // routing. Fall back to the decision as-is and log so the failure
      // is visible in ops dashboards.
      this.logger.error(`attachWorkflowSelection: failed — ${(error as Error).message}`);
      return decision;
    }
  }

  private decisionScoreFields(
    decision: RoutingDecisionResult,
  ): Partial<Parameters<RoutingDecisionsRepository['create']>[0]> {
    return {
      capabilityMatchScore: decision.capabilityMatchScore,
      latencyScore: decision.latencyScore,
      riskScore: decision.riskScore,
      uncertaintyScore: decision.uncertaintyScore,
      explanation: decision.explanation as InputJsonValue | undefined,
      routingDurationMs: decision.routingDurationMs,
      selectedWorkflow: decision.selectedWorkflow ?? null,
      workflowReason: decision.workflowReason ?? null,
    };
  }

  private async storeAndPublishDecision(
    messageId: string | undefined,
    threadId: string,
    messageContent: string,
    decision: RoutingDecisionResult,
    userId?: string,
    requestedAt?: string,
  ): Promise<void> {
    const fallback = decision.fallbackChain[0];
    const modelInventorySnapshot = await this.promptBuilder.getInstalledModels();
    const connectorHealthSnapshot = this.buildConnectorHealthSnapshot();

    await this.decisionsRepository.create({
      messageId,
      threadId,
      ...(userId === undefined ? {} : { userId }),
      messageContent: messageContent.slice(0, 2000),
      selectedProvider: decision.selectedProvider,
      selectedModel: decision.selectedModel,
      routingMode: decision.routingMode,
      confidence: decision.confidence,
      reasonTags: decision.reasonTags,
      privacyClass: decision.privacyClass,
      costClass: decision.costClass,
      fallbackProvider: fallback?.provider,
      fallbackModel: fallback?.model,
      complexityClass: decision.complexityClass as PrismaComplexityClass | undefined,
      detectedCategory: decision.detectedCategory,
      secondaryCategory: decision.secondaryCategory,
      matchCount: decision.matchCount,
      selectedExecutionPath: decision.selectedExecutionPath ?? decision.detectedCategory,
      routeRoadmap: toInputJson(this.buildRouteRoadmap(decision)),
      modelInventorySnapshot: toInputJson(modelInventorySnapshot),
      connectorHealthSnapshot: connectorHealthSnapshot as InputJsonValue,
      ...this.decisionScoreFields(decision),
    });

    this.logRoutingDecision(messageId, threadId, decision);
    this.publishMessageRoutedEvent(
      messageId,
      threadId,
      decision,
      fallback,
      messageContent,
      requestedAt,
    );

    // A local-only prompt is handed to no analyzer or planner: their router model may be hosted.
    if (mustStayOnPremise(decision)) return;

    // Phase 2 shadow — fire-and-forget. Analyzer runs in the background,
    // patches semantic_analysis on the decision row when done. Failures
    // are recorded in the same column with status != SUCCESS so we can
    // monitor analyzer quality without blocking the hot path.
    void this.runSemanticAnalysisShadow(messageId, threadId, messageContent, decision);

    // Phase 4 shadow — fire-and-forget. Planner runs AFTER the analyzer so
    // it can read the SemanticIntentAnalysis row. We wait 12s (analyzer
    // p95 + headroom) then read the decision row to pick up whatever the
    // analyzer wrote. If the analyzer was disabled / failed we skip with
    // SKIPPED_NO_ANALYSIS — the planner needs the analyzer's intent
    // signals to produce a meaningful pick.
    void this.runAiRoutePlannerShadow(messageId, threadId, messageContent, decision);
  }

  private async runSemanticAnalysisShadow(
    messageId: string | undefined,
    threadId: string,
    messageContent: string,
    decision: RoutingDecisionResult,
  ): Promise<void> {
    if (!messageId) {
      // Without a messageId we have no way to correlate the analysis row
      // back to the decision later. Skip silently — Phase 4 hot-path
      // invocation will fix this when it runs analyzer pre-decision.
      return;
    }
    const config = AppConfig.get();
    if (!config.ROUTING_SEMANTIC_ANALYZER_ENABLED) {
      return;
    }
    try {
      const input: SemanticIntentAnalyzerInput = {
        threadId,
        message: messageContent,
        routingMode: decision.routingMode,
        // Phase 2 has no cross-service thread history fetch yet — Phase 3
        // adds that via a chat-service RPC. For now the analyzer works
        // off message + signals only; reasoningSummary will note the
        // missing context.
        keywordSignals: decision.detectedCategory
          ? [{ category: decision.detectedCategory, matchedTerms: [], confidenceBoost: 0.5 }]
          : [],
      };
      const record = await this.semanticAnalyzer.analyze(input);
      await this.decisionsRepository.updateSemanticAnalysisByMessageId(
        messageId,
        toInputJson(record),
      );
      this.logger.debug(
        `runSemanticAnalysisShadow: stored analysis status=${record.status} for messageId=${messageId}`,
      );
    } catch (error) {
      // Shadow path: never propagate, never retry beyond the analyzer's
      // own retry. Log and move on so the hot path stays healthy.
      this.logger.error(
        `runSemanticAnalysisShadow: failed for messageId=${messageId} — ${(error as Error).message}`,
      );
    }
  }

  // Phase 4 — chained shadow. Runs AFTER the analyzer so the planner can
  // read the SemanticIntentAnalysis as input. We wait 12s (analyzer p95 +
  // headroom) then re-fetch the decision row to pick up whatever the
  // analyzer wrote. If no analysis exists (flag off / analyzer failed /
  // no messageId), we skip with SKIPPED_NO_ANALYSIS so dashboards can
  // distinguish "analyzer down" from "planner down".
  private async runAiRoutePlannerShadow(
    messageId: string | undefined,
    threadId: string,
    messageContent: string,
    decision: RoutingDecisionResult,
  ): Promise<void> {
    if (!messageId) {
      return;
    }
    const config = AppConfig.get();
    if (!config.ROUTING_AI_ROUTE_PLANNER_ENABLED) {
      return;
    }
    try {
      // Wait for the analyzer shadow to finish before reading the row.
      // 12s = analyzer p95 (~8s) + headroom. If the analyzer is faster the
      // planner still picks up its output; if slower we accept null and
      // skip with SKIPPED_NO_ANALYSIS so we don't block on each other.
      await new Promise((resolve) => setTimeout(resolve, 12_000));

      const row = await this.decisionsRepository.findFirstByMessageId(messageId);
      const semanticIntent = this.extractSemanticIntent(row?.semanticAnalysis);

      const input: AIRoutePlannerInput = {
        threadId,
        message: messageContent,
        routingMode: decision.routingMode,
        semanticIntent,
        candidates: await this.buildPlannerCandidates(decision),
        routerModel: await this.resolveRouterModel(),
      };
      const record = await this.aiRoutePlanner.plan(input);
      await this.decisionsRepository.updateAiRoutePlanByMessageId(messageId, toInputJson(record));
      this.logger.debug(
        `runAiRoutePlannerShadow: stored plan status=${record.status} for messageId=${messageId}`,
      );
    } catch (error) {
      this.logger.error(
        `runAiRoutePlannerShadow: failed for messageId=${messageId} — ${(error as Error).message}`,
      );
    }
  }

  // Extracts the SemanticIntentAnalysis (or null) from the persisted
  // SemanticIntentAnalysisRecord JSON column. The column stores the full
  // record (status + analysis + metadata); the planner only needs the
  // analysis payload.
  private extractSemanticIntent(semanticAnalysisColumn: unknown): SemanticIntentAnalysis | null {
    if (semanticAnalysisColumn === null || typeof semanticAnalysisColumn !== 'object') {
      return null;
    }
    const record = semanticAnalysisColumn as { analysis?: SemanticIntentAnalysis | null };
    return record.analysis ?? null;
  }

  // Builds the candidate list the planner will see. Phase 4 keeps this
  // minimal — primary + fallback chain from the calibrated decision.
  // Phase 3 (model intelligence enrichment) will replace this with a
  // full provider/model registry snapshot, but the shape stays stable.
  /**
   * The models the planner is allowed to choose between.
   *
   * This used to return the deterministic router's own pick plus its
   * fallbacks, with every capability field blank — so the planner was asked to
   * weigh cost, tier, latency and domain strength across one to three entries
   * that carried none of those fields. It could only ratify what had already
   * been decided.
   *
   * Now it is the live execution catalog, enriched from RouterModelRegistry,
   * with the deterministic choice ordered first so a truncated list can never
   * drop it. A registry read that fails falls back to the old behaviour rather
   * than routing nothing: a degraded plan beats a dead request.
   */
  private async buildPlannerCandidates(
    decision: RoutingDecisionResult,
  ): Promise<PlannerCandidate[]> {
    const preferredKeys = new Set<string>([
      `${decision.selectedProvider}::${decision.selectedModel}`,
      ...(decision.fallbackChain ?? []).map((entry) => `${entry.provider}::${entry.model}`),
    ]);
    try {
      const records = await this.modelRegistry.findExecutionCandidates({});
      if (records.length === 0) {
        return this.buildFallbackPlannerCandidates(preferredKeys);
      }
      const inFlight = this.buildProviderInFlightCounts();
      const candidates = records.map((record) =>
        toPlannerCandidate(record, inFlight.get(record.provider) ?? 0),
      );
      return orderCandidatesForPrompt(
        candidates,
        preferredKeys,
        AI_ROUTE_PLANNER_MAX_CANDIDATES_IN_PROMPT,
      );
    } catch (error) {
      this.logger.warn(
        `buildPlannerCandidates: registry read failed, using the deterministic pick only — ${(error as Error).message}`,
      );
      return this.buildFallbackPlannerCandidates(preferredKeys);
    }
  }

  /**
   * The planner model, chosen against what the Ollama connector actually has.
   *
   * A hardcoded OLLAMA_ROUTER_MODEL fails in both directions: pin a model the
   * deployment never pulled and every plan fails silently until somebody reads
   * the env var, or pin a small one and it stays the planner long after better
   * models appear on the connector. The configured value is now a preference.
   *
   * Falls back to the configured name if the inventory cannot be read — the
   * planner failing is already a handled path (deterministic routing), so this
   * degrades rather than throws.
   */
  private async resolveRouterModel(): Promise<string> {
    const configured = AppConfig.get().OLLAMA_ROUTER_MODEL;
    try {
      const installed = await this.promptBuilder.getInstalledModels();
      return resolveRouterModel(configured, installed);
    } catch (error) {
      this.logger.warn(
        `resolveRouterModel: inventory read failed, using configured "${configured}" — ${(error as Error).message}`,
      );
      return configured;
    }
  }

  /** The pre-enrichment shape, kept for the degraded path only. */
  private buildFallbackPlannerCandidates(preferredKeys: ReadonlySet<string>): PlannerCandidate[] {
    return [...preferredKeys].map((key) => {
      const [provider = '', model = ''] = key.split('::');
      return { provider, model, isAvailable: true, isRouterOnly: false, isExecutionModel: true };
    });
  }

  /**
   * How many requests each provider is already carrying.
   *
   * Derived from the latency cache rather than a new counter: a provider whose
   * observed latency has climbed above the slow threshold is the one to route
   * around. It is a coarse signal and it is labelled as one in the prompt —
   * the planner treats it as a tie-breaker, never as a capability.
   */
  private buildProviderInFlightCounts(): Map<string, number> {
    const slowThresholdMs = AppConfig.get().ROUTING_PROVIDER_SLOW_THRESHOLD_MS;
    const counts = new Map<string, number>();
    for (const [provider, latencyMs] of this.providerLatencyCache) {
      counts.set(provider, latencyMs >= slowThresholdMs ? 1 : 0);
    }
    return counts;
  }

  private buildConnectorHealthSnapshot(): {
    connectorHealth: Record<string, boolean>;
    runtimeHealth: Record<string, boolean>;
    providerLatencyMs: Record<string, number>;
    providerCircuitOpenUntil: Record<string, number>;
  } {
    return {
      connectorHealth: Object.fromEntries(this.connectorHealthCache),
      runtimeHealth: Object.fromEntries(this.runtimeHealthCache),
      providerLatencyMs: Object.fromEntries(this.providerLatencyCache),
      providerCircuitOpenUntil: this.getActiveProviderCircuits(),
    };
  }

  private buildRouteRoadmap(decision: RoutingDecisionResult): {
    selectedProvider: string;
    selectedModel: string;
    fallbackChain: RoutingDecisionResult['fallbackChain'];
    detectedCategory: string | null;
    secondaryCategory: string | null;
  } {
    return {
      selectedProvider: decision.selectedProvider,
      selectedModel: decision.selectedModel,
      fallbackChain: decision.fallbackChain,
      detectedCategory: decision.detectedCategory ?? null,
      secondaryCategory: decision.secondaryCategory ?? null,
    };
  }

  private logRoutingDecision(
    messageId: string | undefined,
    threadId: string,
    decision: RoutingDecisionResult,
  ): void {
    this.structuredLogger.logAction({
      level: LogLevel.INFO,
      message: `Routing decision: ${decision.selectedProvider}/${decision.selectedModel} (confidence: ${String(decision.confidence)})`,
      action: 'routing_decision',
      service: RoutingService.name,
      messageId: messageId ?? undefined,
      threadId,
      provider: decision.selectedProvider,
      model: decision.selectedModel,
      metadata: {
        routingMode: decision.routingMode,
        confidence: decision.confidence,
        reasonTags: decision.reasonTags,
      },
    });
  }

  private publishMessageRoutedEvent(
    messageId: string | undefined,
    threadId: string,
    decision: RoutingDecisionResult,
    fallback: RoutingDecisionResult['fallbackChain'][number] | undefined,
    messageContent: string,
    requestedAt?: string,
  ): void {
    const judgeEnabled = this.shouldAutoTriggerJudge(messageContent);
    void this.rabbitMQService.publish(EventPattern.MESSAGE_ROUTED, {
      messageId,
      threadId,
      selectedProvider: decision.selectedProvider,
      selectedModel: decision.selectedModel,
      routingMode: decision.routingMode,
      routerModel: decision.routerModel ?? null,
      fallbackProvider: fallback?.provider,
      fallbackModel: fallback?.model,
      fallbackChain: decision.fallbackChain,
      detectedCategory: decision.detectedCategory,
      // Live UAT (2026-08-16) — always-populated on RoutingDecisionResult but
      // never threaded onto the event; chat-service's routeRoadmap, and the
      // frontend's "Why this model?" panel that reads it, silently rendered
      // these as "—"/"Unknown" for every message.
      confidence: decision.confidence,
      costClass: decision.costClass,
      // Phase 7 — auto-trigger judge for high-risk domains. Only fires
      // when ROUTING_JUDGE_HIGH_RISK_ENABLED=true; otherwise stays
      // undefined and the chat-service falls back to its own
      // category-based heuristic.
      judgeEnabled,
      // Phase 6 — workflow live wiring. Consumers (chat-service) can act
      // on this to swap in SEARCH_FIRST execution; null means the v1
      // hot path is in effect and DIRECT_LLM is assumed downstream.
      selectedWorkflow: decision.selectedWorkflow ?? null,
      workflowReason: decision.workflowReason ?? null,
      ...this.optionalRoutedFields(decision),
      // Which request this decision answers. A redelivered message.created is routed again and gets a new
      // `timestamp` below, so chat-service builds its run id from this stamp (the same request, the same run).
      ...(requestedAt === undefined ? {} : { requestedAt }),
      timestamp: new Date().toISOString(),
    });
  }

  /** The `message.routed` fields that are present only when the decision carries them. */
  private optionalRoutedFields(decision: RoutingDecisionResult): OptionalRoutedFields {
    return {
      // F6 (ADR-119) — a manual pick's model writes the file it asked for.
      // Absent on every other decision; chat-service then uses FILE_WRITER.
      ...(decision.fileWriter === undefined ? {} : { fileWriter: decision.fileWriter }),
      // A picked model's smart fallback: what chat-service may answer with when
      // it fails, and the suggestions shown when everything failed.
      ...(decision.pickedModelSubstitutes === undefined
        ? {}
        : { pickedModelSubstitutes: decision.pickedModelSubstitutes }),
      // "use grok to …": the request without the directive for the target model,
      // or the notice that the named model could not be used.
      ...(decision.namedModelPrompt === undefined
        ? {}
        : { namedModelPrompt: decision.namedModelPrompt }),
      ...(decision.namedModelNotice === undefined
        ? {}
        : { namedModelNotice: decision.namedModelNotice }),
      // ADR-218: what this turn asks to be produced. Absent = keywords found no
      // generation; chat-service then keeps its legacy behaviour.
      ...(decision.turnIntent === undefined ? {} : { turnIntent: decision.turnIntent }),
      // No model on the plan can answer: chat-service refuses with this code.
      ...(decision.routingRefusalCode === undefined
        ? {}
        : { routingRefusalCode: decision.routingRefusalCode }),
    };
  }

  // Phase 7 — returns true if the message warrants an auto-judge based
  // on keyword match or (when the analyzer is enabled hot-path) the
  // analyzer's riskLevel. Returns undefined when the flag is off so
  // downstream chat-service keeps using its existing category heuristic
  // (no change in behaviour for v1 users).
  private shouldAutoTriggerJudge(messageContent: string): boolean | undefined {
    const config = AppConfig.get();
    if (!config.ROUTING_JUDGE_HIGH_RISK_ENABLED) {
      return undefined;
    }
    const signal = detectHighRisk(messageContent, null);
    if (signal.isHighRisk) {
      this.logger.log(
        `shouldAutoTriggerJudge: high-risk detected matchedKeywords=[${signal.matchedKeywords.slice(0, 5).join(', ')}]`,
      );
    }
    return signal.isHighRisk;
  }

  private handleConnectorHealthChecked(data: unknown): void {
    const payload = data as Record<string, unknown>;
    const provider = payload['provider'] as string | undefined;
    const status = payload['status'] as string | undefined;

    if (provider && status) {
      const isHealthy = status === 'HEALTHY';
      this.logger.debug(`handleConnectorHealthChecked: provider=${provider} status=${status}`);
      this.connectorHealthCache.set(provider, isHealthy);
    }
  }

  private handleConnectorSynced(data: unknown): void {
    const payload = data as Record<string, unknown>;
    const runtime = payload['runtime'] as string | undefined;
    const provider = payload['provider'] as string | undefined;

    if (runtime) {
      this.logger.debug(`handleConnectorSynced: runtime=${runtime} marked healthy`);
      this.runtimeHealthCache.set(runtime, true);
    }
    if (provider) {
      this.logger.debug(`handleConnectorSynced: provider=${provider} marked healthy`);
      this.connectorHealthCache.set(provider, true);
    }
    this.promptBuilder.invalidateCache();
  }

  private handleModelChanged(event: string): void {
    this.logger.log(`handleModelChanged: ${event} received — invalidating prompt cache`);
    this.promptBuilder.invalidateCache();
  }

  private handleMessageCompleted(data: unknown): void {
    const payload = data as Record<string, unknown>;
    const providerRaw = payload['provider'];
    const latencyRaw = payload['latencyMs'];

    if (typeof providerRaw !== 'string' || typeof latencyRaw !== 'number' || latencyRaw < 0) {
      return;
    }

    const provider = this.normalizeProviderName(providerRaw);
    const latencyMs = Math.round(latencyRaw);
    const config = this.getRuntimeRoutingConfig();

    this.recordProviderLatency(provider, latencyMs, config.latencyEwmaWeight);
    this.applyLatencyCircuit(provider, latencyMs, config);
    this.pruneExpiredProviderCircuits();

    void this.routerEducationManager.ingestExecutionOutcome(
      this.buildExecutionOutcomePayload(payload, provider, latencyMs),
    );
  }

  private recordProviderLatency(provider: string, latencyMs: number, weight: number): void {
    const prevLatency = this.providerLatencyCache.get(provider);
    const nextLatency =
      typeof prevLatency === 'number'
        ? Math.round(prevLatency * weight + latencyMs * (1 - weight))
        : latencyMs;
    this.providerLatencyCache.set(provider, nextLatency);
  }

  private applyLatencyCircuit(
    provider: string,
    latencyMs: number,
    config: {
      providerSlowThresholdMs: number;
      providerSlowStreak: number;
      providerCircuitOpenMs: number;
    },
  ): void {
    if (latencyMs >= config.providerSlowThresholdMs) {
      const nextStreak = (this.providerSlowStreakCache.get(provider) ?? 0) + 1;
      this.providerSlowStreakCache.set(provider, nextStreak);
      if (nextStreak >= config.providerSlowStreak) {
        this.openLatencyCircuit(provider, config.providerCircuitOpenMs);
      }
      return;
    }
    this.providerSlowStreakCache.set(provider, 0);
    const openUntil = this.providerCircuitOpenUntilCache.get(provider);
    if (typeof openUntil === 'number' && openUntil > Date.now()) {
      this.removeProviderCircuit(provider);
      this.logger.log(`handleMessageCompleted: closing latency circuit for ${provider}`);
    }
  }

  private openLatencyCircuit(provider: string, circuitOpenMs: number): void {
    const openUntil = Date.now() + circuitOpenMs;
    this.providerCircuitOpenUntilCache.set(provider, openUntil);
    this.providerSlowStreakCache.set(provider, 0);
    this.logger.warn(
      `handleMessageCompleted: opening latency circuit for ${provider} until ${new Date(openUntil).toISOString()}`,
    );
  }

  private buildExecutionOutcomePayload(
    payload: Record<string, unknown>,
    provider: string,
    latencyMs: number,
  ): {
    messageId: string;
    threadId: string;
    assistantMessageId: string | undefined;
    provider: string;
    model: string;
    latencyMs: number;
    executionSuccess: boolean;
    finalStatus: string | undefined;
    errorMessage: string | undefined;
    usedFallback: boolean;
    judgeDecision: string | undefined;
    judgeConfidence: number | undefined;
    criticScore: number | undefined;
    reRouted: boolean;
    detectedCategory: string | undefined;
  } {
    return {
      messageId: this.asString(payload['messageId']) ?? '',
      threadId: this.asString(payload['threadId']) ?? '',
      assistantMessageId: this.asString(payload['assistantMessageId']),
      provider,
      model: this.asString(payload['model']) ?? '',
      latencyMs,
      executionSuccess: payload['executionSuccess'] === false ? false : true,
      finalStatus: this.asString(payload['finalStatus']),
      errorMessage: this.asString(payload['errorMessage']),
      usedFallback: payload['usedFallback'] === true,
      judgeDecision: this.asString(payload['judgeDecision']),
      judgeConfidence: this.asNumber(payload['judgeConfidence']),
      criticScore: this.asNumber(payload['criticScore']),
      reRouted: payload['reRouted'] === true,
      detectedCategory: this.asString(payload['detectedCategory']),
    };
  }

  private asString(value: unknown): string | undefined {
    return typeof value === 'string' ? value : undefined;
  }

  private asNumber(value: unknown): number | undefined {
    return typeof value === 'number' ? value : undefined;
  }

  private async handleMessageFeedbackSet(data: unknown): Promise<void> {
    const payload = data as Record<string, unknown>;
    const messageId = this.asString(payload['messageId']) ?? '';
    const threadId = this.asString(payload['threadId']) ?? '';
    const feedback = this.asFeedback(payload['feedback']);

    if (messageId.length === 0 || threadId.length === 0 || feedback === null) {
      return;
    }

    await this.routerEducationManager.ingestFeedbackSignal({
      messageId,
      threadId,
      feedback,
      provider: this.asString(payload['provider']),
      model: this.asString(payload['model']),
      detectedCategory: this.asString(payload['detectedCategory']),
    });
  }

  private asFeedback(value: unknown): RouterFeedbackPolarity | null {
    return value === 'positive' || value === 'negative' ? value : null;
  }

  private pruneExpiredProviderCircuits(): void {
    const now = Date.now();
    for (const [name, openUntil] of this.providerCircuitOpenUntilCache) {
      if (openUntil <= now) {
        this.providerCircuitOpenUntilCache.delete(name);
      }
    }
  }

  private getActiveProviderCircuits(): Record<string, number> {
    this.pruneExpiredProviderCircuits();
    return Object.fromEntries(this.providerCircuitOpenUntilCache);
  }

  private normalizeProviderName(provider: string): string {
    const normalized = provider.trim();
    return normalized.toLowerCase() === 'local-ollama' ? 'local-ollama' : normalized.toUpperCase();
  }

  private removeProviderCircuit(provider: string): void {
    this.providerCircuitOpenUntilCache.delete(provider);
  }

  private getRuntimeRoutingConfig(): {
    localDegradeLatencyMs: number;
    latencyPenaltyStepMs: number;
    latencyEwmaWeight: number;
    providerSlowThresholdMs: number;
    providerSlowStreak: number;
    providerCircuitOpenMs: number;
  } {
    try {
      const config = AppConfig.get();
      return {
        localDegradeLatencyMs: config.ROUTING_LOCAL_DEGRADE_LATENCY_MS,
        latencyPenaltyStepMs: config.ROUTING_LATENCY_PENALTY_STEP_MS,
        latencyEwmaWeight: config.ROUTING_LATENCY_EWMA_WEIGHT,
        providerSlowThresholdMs: config.ROUTING_PROVIDER_SLOW_THRESHOLD_MS,
        providerSlowStreak: config.ROUTING_PROVIDER_SLOW_STREAK,
        providerCircuitOpenMs: config.ROUTING_PROVIDER_CIRCUIT_OPEN_MS,
      };
    } catch {
      return {
        localDegradeLatencyMs: 18_000,
        latencyPenaltyStepMs: 6_000,
        latencyEwmaWeight: 0.7,
        providerSlowThresholdMs: 15_000,
        providerSlowStreak: 3,
        providerCircuitOpenMs: 90_000,
      };
    }
  }
}
