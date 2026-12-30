import { LongIoPolicy } from '../../../common/enums/long-io-policy.enum';
import { Injectable, Logger } from '@nestjs/common';
import { MediaFinalStepManager } from './media-final-step.manager';
import { runInMediaTurn } from '../utilities/media-turn.utility';
import type { MediaFinalStepResult } from '../types/media-tools.types';
import type { AssembledContext } from '../types/context.types';
import { labToolMetaPart } from '../utilities/media-metadata.utility';
import { linkableAnswer, surfaceResearchMetaPart } from '../utilities/stored-citations.utility';
import { attachmentMemoryMetaPart } from '../utilities/attachment-memory.utility';
import type { AttachmentMemoryPart } from '../types/attachment-memory.types';
import { randomUUID } from 'node:crypto';

import { ModelSelectionMode } from '../../../common/enums/model-selection-mode.enum';
import { OrchestrationStageStatus } from '../../../common/enums/orchestration-stage-status.enum';
import { ResearchMode } from '../../../common/enums/research-mode.enum';
import { DEFAULT_CANDIDATE_MODEL } from '../constants/best-of-n.constants';
import { ChatMessagesRepository } from '../repositories/chat-messages.repository';
import { ChatThreadsRepository } from '../../chat-threads/repositories/chat-threads.repository';
import { ChatStreamService } from '../services/chat-stream.service';
import { AdvancedModuleModelSelectionService } from '../services/advanced-module-model-selection.service';
import { LocalModelSelectionService } from '../services/local-model-selection.service';
import { ChatContextGatewayManager } from './chat-context-gateway.manager';
import { withRunWorkspace } from '../utilities/surface-search-run.utility';
import { ModeExecutionGatewayManager } from './mode-execution-gateway.manager';
import { pluginRefsMetadata } from '../utilities/plugin-refs.utility';
import { ChatSurface } from '../../../common/enums/chat-surface.enum';
import { MODE_HISTORY_MESSAGE_LIMIT } from '../constants/chat-context-gateway.constants';
import { TokenLedgerContext } from '@claw/shared-types';
import { QualityCheckManager } from './quality-check.manager';
import { ResearchEnricherManager } from './research-enricher.manager';
import type { BestOfNMessageDto } from '../dto/best-of-n-message.dto';
import type { AdvancedModelSelectionResolution } from '../types/advanced-model-selection.types';
import type { ResearchOrchestrationResult } from '../types/research-enricher.types';
import type { BestOfNResponse, CandidateResult } from '../types/best-of-n.types';
import type { ChatContextBundle } from '../types/chat-context-gateway.types';
import { RoutingMode } from '../../../generated/prisma';
import { PAYG_WORKFLOW_BEST_OF_N } from '../constants/payg.constants';

import { resolveOrchestrationThread } from '../utilities/orchestration-thread.utility';
import { resolveLabCallTarget } from '../utilities/lab-model-target.utility';
import { userFacingErrorText } from '../utilities/provider-http-failure.utility';
import { PROVIDER_REQUEST_FAILED_MESSAGE } from '../constants/provider-credit.constants';

/**
 * Generates N candidate answers and picks the best via quality scoring.
 *
 * Model selection semantics:
 * - AUTO: N candidates may use a mixed model set. LocalModelSelectionService resolves
 *   an execution plan from the installed-model inventory; diversity across candidates
 *   is intentional to surface the best-scoring response.
 * - MANUAL_MODEL: ALL N candidates run with the single user-selected model. Diversity
 *   comes from sampling variance (temperature, seed). If the requested model is
 *   unsupported or unavailable, AdvancedModuleModelSelectionService throws
 *   BusinessException before any candidate runs.
 * - If `dto.models` is explicitly provided, it overrides auto candidate assignment
 *   but NOT the user's manual selection (manual wins).
 */
@Injectable()
export class BestOfNManager {
  private readonly logger = new Logger(BestOfNManager.name);

  constructor(
    private readonly chatMessagesRepository: ChatMessagesRepository,
    private readonly chatThreadsRepository: ChatThreadsRepository,
    private readonly chatStreamService: ChatStreamService,
    private readonly qualityCheckManager: QualityCheckManager,
    private readonly chatContextGateway: ChatContextGatewayManager,
    private readonly modeExecutionGateway: ModeExecutionGatewayManager,
    private readonly researchEnricherManager: ResearchEnricherManager,
    private readonly advancedModelSelectionService?: AdvancedModuleModelSelectionService,
    private readonly localModelSelection?: LocalModelSelectionService,
    private readonly mediaFinalStep?: MediaFinalStepManager,
  ) {}

  async executeBestOfN(
    userId: string,
    dto: BestOfNMessageDto,
    userToken: string,
  ): Promise<BestOfNResponse> {
    this.logger.log(`executeBestOfN: starting for user ${userId}, n=${String(dto.n)}`);

    const threadId = await this.resolveThreadId(userId, dto);
    const selection = await this.resolveSelection(dto);

    const userMessage = await this.chatMessagesRepository.create({
      threadId,
      role: 'USER',
      content: dto.content,
      metadata: {
        bestOfNRequest: true,
        modelSelection: selection,
        ...(dto.fileIds !== undefined && dto.fileIds.length > 0 ? { fileIds: dto.fileIds } : {}),
        ...pluginRefsMetadata(dto.pluginRefs, dto.platformCards),
      },
    });

    void runInMediaTurn(this.mediaFinalStep, threadId, () =>
      this.executeInBackground(
        threadId,
        dto.content,
        dto.n,
        userId,
        selection,
        dto.models,
        dto.researchMode,
        dto.researchProviderId,
        userToken,
        dto.fileIds,
      ),
    );

    return { messageId: userMessage.id, threadId };
  }

  async executeInBackground(
    threadId: string,
    content: string,
    n: number,
    userId: string,
    selectionOrModels?: AdvancedModelSelectionResolution | string[],
    models?: string[],
    researchMode?: ResearchMode,
    researchProviderId?: string,
    userToken?: string,
    fileIds?: string[],
  ): Promise<void> {
    const startTime = Date.now();
    try {
      const isLegacyModels = Array.isArray(selectionOrModels);
      const resolvedSelection = isLegacyModels
        ? await this.buildAutoSelection()
        : (selectionOrModels ?? (await this.buildAutoSelection()));
      const candidateModels = this.buildCandidateModels(
        n,
        resolvedSelection,
        isLegacyModels ? selectionOrModels : models,
      );
      // Shared enricher transcript across all N candidates.
      const research = {
        threadId,
        mode: researchMode,
        query: content,
        userToken: userToken ?? '',
        providerId: researchProviderId,
      };
      const enrichment = await this.researchEnricherManager.enrichForOrchestration(research);
      // One bundle, shared by every candidate: N candidates answering the same
      // question must see the same conversation, files and memories, and
      // building it once also means one set of retrievals rather than N.
      // Rule 42 §18: an attachment-only send's request IS the attachment —
      // spelled out once here for every stage below, never stored.
      const { bundle, request } = withRunWorkspace(
        await this.buildSharedBundle(userId, threadId, enrichment, fileIds),
        userId,
        { ...research, transcript: enrichment.transcript },
      );
      const candidates = await this.runCandidates(
        threadId,
        request,
        candidateModels,
        startTime,
        enrichment.systemPrompt,
        userId,
        bundle,
        resolvedSelection,
      );
      const { best, ranked } = this.scoreAndAnnounce(threadId, candidates, content);

      const final = await this.mediaFinalStep?.finalizeForBundle(
        bundle,
        resolvedSelection,
        TokenLedgerContext.BEST_OF_N,
        best.content,
      );
      await this.storeWinnerMessage(
        threadId,
        best,
        ranked,
        resolvedSelection,
        enrichment.transcript,
        final,
        bundle.context.attachmentMemory,
        bundle.context,
      );

      this.safeEmitStage(threadId, {
        label: 'Complete',
        status: OrchestrationStageStatus.COMPLETED,
        stageId: 'best-of-n:complete',
      });
      this.chatStreamService.emitCompletion(threadId, best.provider, best.model);
    } catch (error: unknown) {
      await this.handleBackgroundFailure(threadId, error);
    }
  }

  private scoreAndAnnounce(
    threadId: string,
    candidates: CandidateResult[],
    content: string,
  ): { best: CandidateResult; ranked: CandidateResult[] } {
    this.safeEmitStage(threadId, {
      label: 'Scoring',
      status: OrchestrationStageStatus.ACTIVE,
      detail: `${String(candidates.length)} candidates scored on quality`,
      stageId: 'best-of-n:scoring',
    });
    const ranked = this.rankCandidates(candidates, content);
    const best = ranked[0];

    if (!best) {
      throw new Error('No candidates produced a result');
    }
    this.safeEmitStage(threadId, {
      label: 'Scoring',
      status: OrchestrationStageStatus.COMPLETED,
      detail: `Top score ${String(best.qualityScore.toFixed(2))}`,
      stageId: 'best-of-n:scoring',
    });
    this.safeEmitStage(threadId, {
      label: 'Selecting winner',
      status: OrchestrationStageStatus.COMPLETED,
      detail: `${best.model} — rank 1 of ${String(ranked.length)}`,
      stageId: 'best-of-n:winner',
    });
    return { best, ranked };
  }

  private async buildSharedBundle(
    userId: string,
    threadId: string,
    enrichment: ResearchOrchestrationResult,
    fileIds: string[] | undefined,
  ): Promise<ChatContextBundle> {
    return this.chatContextGateway.build({
      userId,
      threadId,
      surface: ChatSurface.BEST_OF_N,
      historyLimit: MODE_HISTORY_MESSAGE_LIMIT,
      // The enricher's transcript used to be glued to the front of the raw
      // prompt, then merged as a plain `personaInstruction` with no
      // grounding flag. `researchEvidenceInstruction` routes it through
      // `injectResearchEvidenceIntoContext`, which sets
      // `researchGroundingInjected` so the final-user-turn reminder fires for
      // every candidate.
      ...(enrichment.systemPrompt.length > 0
        ? { researchEvidenceInstruction: enrichment.systemPrompt }
        : {}),
      // Attachments were not merely ignored by the orchestration modes: they
      // were not expressible. The DTOs carried no file field at all, so a
      // user could attach a document in Compare and not in Best-of-N. The
      // list is spread only when it has entries, so an absent attachment
      // stays absent rather than arriving as an empty array.
      ...(fileIds !== undefined && fileIds.length > 0 ? { fileIds } : {}),
    });
  }

  private async storeWinnerMessage(
    threadId: string,
    best: CandidateResult,
    ranked: CandidateResult[],
    selection: AdvancedModelSelectionResolution,
    transcript: ResearchOrchestrationResult['transcript'],
    final?: MediaFinalStepResult,
    memory?: readonly AttachmentMemoryPart[],
    context?: AssembledContext,
  ): Promise<void> {
    const research = surfaceResearchMetaPart(transcript);
    const saved = await this.chatMessagesRepository.create({
      threadId,
      role: 'ASSISTANT',
      content: linkableAnswer(final?.content ?? best.content, research),
      provider: best.provider,
      model: best.model,
      latencyMs: best.latencyMs,
      usedFallback: false,
      routingMode:
        selection.modelSelectionMode === 'MANUAL_MODEL'
          ? RoutingMode.MANUAL_MODEL
          : RoutingMode.AUTO,
      metadata: {
        bestOfN: true,
        candidates: ranked.map((part) => ({
          ...part,
          content: linkableAnswer(part.content, research),
        })),
        bestRank: 1,
        ...labToolMetaPart(final ?? {}, context),
        ...attachmentMemoryMetaPart(memory),
        modelSelection: selection,
        ...research,
      },
    });
    void this.mediaFinalStep?.linkSaved(final, threadId, saved.id);
  }

  private async handleBackgroundFailure(threadId: string, error: unknown): Promise<void> {
    const errorMsg = userFacingErrorText(error, PROVIDER_REQUEST_FAILED_MESSAGE);
    this.logger.error(`executeInBackground: failed for thread ${threadId} - ${errorMsg}`);
    this.safeEmitStage(threadId, {
      label: 'Best-of-N failed',
      status: OrchestrationStageStatus.ERROR,
      detail: errorMsg,
      stageId: 'best-of-n:error',
    });
    this.chatStreamService.emitError(threadId, errorMsg);
    try {
      await this.storeErrorMessage(threadId, errorMsg);
    } catch (storeError: unknown) {
      const storeMsg = storeError instanceof Error ? storeError.message : 'Store failed';
      this.logger.error(`executeInBackground: failed to store error message — ${storeMsg}`);
    }
  }

  private buildCandidateModels(
    n: number,
    selection: AdvancedModelSelectionResolution,
    models?: string[],
  ): string[] {
    if (selection.modelSelectionMode === 'MANUAL_MODEL') {
      return Array.from({ length: n }, () => selection.actualModel);
    }
    return models && models.length > 0
      ? models
      : Array.from({ length: n }, () => DEFAULT_CANDIDATE_MODEL);
  }

  private async runCandidates(
    threadId: string,
    content: string,
    candidateModels: string[],
    startTime: number,
    researchEvidence: string,
    userId: string,
    bundle: ChatContextBundle,
    selection: AdvancedModelSelectionResolution,
  ): Promise<CandidateResult[]> {
    const resolvedModels = candidateModels.includes(DEFAULT_CANDIDATE_MODEL)
      ? ((await this.localModelSelection?.resolveModelList(candidateModels.length)) ??
        Array.from({ length: candidateModels.length }, () => 'AUTO'))
      : candidateModels;
    const total = resolvedModels.length;
    const results = await Promise.allSettled(
      resolvedModels.map((model, index) => {
        const stageId = `best-of-n:sample:${String(index + 1)}`;
        this.safeEmitStage(threadId, {
          label: `Sampling ${String(index + 1)}/${String(total)}`,
          status: OrchestrationStageStatus.ACTIVE,
          detail: model,
          stageId,
        });
        return this.runOneCandidate(
          bundle,
          model,
          content,
          startTime,
          researchEvidence,
          userId,
          new Set(resolvedModels).size,
          selection,
        ).then(
          (value) => {
            this.safeEmitStage(threadId, {
              label: `Sampling ${String(index + 1)}/${String(total)}`,
              status: OrchestrationStageStatus.COMPLETED,
              detail: `${model} — quality ${String(value.qualityScore.toFixed(2))}`,
              stageId,
            });
            return value;
          },
          (reason: unknown) => {
            const errMsg = userFacingErrorText(reason, PROVIDER_REQUEST_FAILED_MESSAGE);
            this.safeEmitStage(threadId, {
              label: `Sampling ${String(index + 1)}/${String(total)}`,
              status: OrchestrationStageStatus.ERROR,
              detail: `${model} — ${errMsg}`,
              stageId,
            });
            throw reason instanceof Error ? reason : new Error(errMsg);
          },
        );
      }),
    );

    return results
      .map((result, index) => {
        if (result.status === 'fulfilled') {
          return result.value;
        }
        const msg = result.reason instanceof Error ? result.reason.message : 'Candidate failed';
        this.logger.warn(`runCandidates: candidate ${String(index)} failed — ${msg}`);
        return null;
      })
      .filter((c): c is CandidateResult => c !== null);
  }

  private safeEmitStage(
    threadId: string,
    payload: {
      label: string;
      status: OrchestrationStageStatus;
      detail?: string;
      stageId?: string;
    },
  ): void {
    try {
      this.chatStreamService.emitOrchestrationStage(threadId, payload);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unknown emit error';
      this.logger.warn(`safeEmitStage: failed to emit "${payload.label}" — ${msg}`);
    }
  }

  private rankCandidates(candidates: CandidateResult[], _content: string): CandidateResult[] {
    const sorted = [...candidates].sort((a, b) => b.qualityScore - a.qualityScore);
    return sorted.map((candidate, index) => ({ ...candidate, rank: index + 1 }));
  }

  /**
   * One candidate, through the same chokepoint a chat turn uses.
   *
   * This used to post an `OllamaGenerateRequest` straight at
   * `/api/v1/ollama/generate`, which pinned every candidate to a local model —
   * an account with only a cloud connector could not run this mode at all —
   * and metered through a second, parallel accounting path. It now carries the
   * full context bundle and can name any connector the user has.
   */
  private async runOneCandidate(
    bundle: ChatContextBundle,
    model: string,
    content: string,
    _globalStartTime: number,
    _researchEvidence: string,
    _userId: string,
    readingLanes: number,
    selection: AdvancedModelSelectionResolution,
  ): Promise<CandidateResult> {
    const candidateStart = Date.now();
    const target = resolveLabCallTarget(model, selection);

    const response = await this.modeExecutionGateway.run({
      bundle,
      prompt: content,
      provider: target.provider,
      model: target.model,
      ledgerContext: TokenLedgerContext.BEST_OF_N,
      // Each candidate is the user's own request, so a whole-document request is carried out part by part.
      longIo: LongIoPolicy.FULL,
      finishSearch: true,
      readingLanes,
      paygCall: {
        workflow: PAYG_WORKFLOW_BEST_OF_N,
        requestId: `best-of-n:candidate:${randomUUID()}`,
      },
    });

    const latencyMs = Date.now() - candidateStart;
    const responseContent = response.content ?? '';
    // Quota is no longer recorded here: `callProvider` is the universal token
    // deduction chokepoint and records every call that passes through it. The
    // hand-rolled `recordUsage` this method used to make was a second path to
    // the same ledger, which is exactly what this batch removes.
    const qualityResult = this.qualityCheckManager.checkResponseQuality(responseContent, content);

    return {
      content: responseContent,
      provider: target.provider,
      model: target.model,
      latencyMs,
      qualityScore: qualityResult.score,
      qualityReasons: qualityResult.reasons,
      rank: 0,
    };
  }

  private async resolveThreadId(userId: string, dto: BestOfNMessageDto): Promise<string> {
    const thread = await resolveOrchestrationThread(this.chatThreadsRepository, userId, {
      threadId: dto.threadId,
      title: `Best-of-N: ${dto.content.slice(0, 50)}`,
      routingMode: RoutingMode.AUTO,
      contextPackIds: dto.contextPackIds,
    });
    return thread.id;
  }

  private async storeErrorMessage(threadId: string, errorMsg: string): Promise<void> {
    await this.chatMessagesRepository.create({
      threadId,
      role: 'ASSISTANT',
      content: `\u26A0\uFE0F ${errorMsg}`,
      provider: 'local-ollama',
      model: (await this.localModelSelection?.resolveDefaultModel()) ?? 'AUTO',
      routingMode: RoutingMode.AUTO,
      usedFallback: true,
      metadata: { error: true },
    });
  }

  private async resolveSelection(
    dto: BestOfNMessageDto,
  ): Promise<AdvancedModelSelectionResolution> {
    return this.advancedModelSelectionService
      ? this.advancedModelSelectionService.resolveSelection(
          {
            modelSelectionMode: dto.modelSelectionMode,
            requestedProvider: dto.requestedProvider,
            requestedModel: dto.requestedModel,
            requestedDisplayName: dto.requestedDisplayName,
            selectedModelSource: dto.selectedModelSource,
          },
          (await this.localModelSelection?.resolveDefaultModel()) ?? DEFAULT_CANDIDATE_MODEL,
        )
      : this.buildAutoSelection({
          requestedProvider: dto.requestedProvider ?? null,
          requestedModel: dto.requestedModel ?? null,
          requestedDisplayName: dto.requestedDisplayName,
          selectedModelSource: dto.selectedModelSource ?? null,
        });
  }

  private async buildAutoSelection(
    overrides?: Partial<AdvancedModelSelectionResolution>,
  ): Promise<AdvancedModelSelectionResolution> {
    const actualModel =
      overrides?.requestedModel ??
      (await this.localModelSelection?.resolveDefaultModel()) ??
      DEFAULT_CANDIDATE_MODEL;
    return {
      modelSelectionMode: overrides?.requestedModel
        ? ModelSelectionMode.MANUAL_MODEL
        : ModelSelectionMode.AUTO,
      requestedProvider: overrides?.requestedProvider ?? null,
      requestedModel: overrides?.requestedModel ?? null,
      requestedDisplayName: overrides?.requestedDisplayName ?? null,
      selectedModelSource: overrides?.selectedModelSource ?? null,
      actualProvider: 'local-ollama',
      actualModel,
    };
  }
}
