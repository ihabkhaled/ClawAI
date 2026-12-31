import { randomUUID } from 'node:crypto';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { MediaFinalStepManager } from './media-final-step.manager';
import { runInMediaTurn } from '../utilities/media-turn.utility';
import type { MediaFinalStepResult } from '../types/media-tools.types';
import { labToolMetaPart } from '../utilities/media-metadata.utility';
import { linkableAnswer, surfaceResearchMetaPart } from '../utilities/stored-citations.utility';
import { attachmentMemoryMetaPart } from '../utilities/attachment-memory.utility';
import type { AttachmentMemoryPart } from '../types/attachment-memory.types';
import { PaygSurface, TokenLedgerContext } from '@claw/shared-types';

import { EscalationChainStatus } from '../../../common/enums/escalation-chain-status.enum';
import { OrchestrationStageStatus } from '../../../common/enums/orchestration-stage-status.enum';
import { ResearchMode } from '../../../common/enums/research-mode.enum';
import { DEFAULT_QUALITY_THRESHOLD } from '../constants/escalation-chain.constants';
import { PAYG_WORKFLOW_ESCALATION_CHAIN } from '../constants/payg.constants';
import { ChatMessagesRepository } from '../repositories/chat-messages.repository';
import { ChatStreamService } from '../services/chat-stream.service';
import type {
  EscalationChainResponse,
  EscalationChainResult,
  EscalationChainStep,
  EscalationStepResult,
} from '../types/escalation-chain.types';
import type { AssembledContext } from '../types/context.types';
import type { LlmResponse, ThreadSettings } from '../types/execution.types';
import type { ResearchTranscript } from '../types/research-transcript.types';
import { ChatExecutionManager } from './chat-execution.manager';
import { pluginRefsMetadata } from '../utilities/plugin-refs.utility';
import type { PluginRef } from '../types/plugin-tools.types';
import { ChatContextGatewayManager } from './chat-context-gateway.manager';
import { SurfaceLongIoManager } from './surface-long-io.manager';
import { SurfacePromisedSearchManager } from './surface-promised-search.manager';
import { resolveContextTurnText } from '../utilities/attachment-only-turn.utility';
import { searchRunFor } from '../utilities/surface-search-run.utility';
import type { SurfacePromisedSearchRun } from '../types/surface-promised-search.types';
import { LongIoPolicy } from '../../../common/enums/long-io-policy.enum';
import { MEDIA_STOPPED_TEXT } from '../constants/media-tools.constants';
import type { PaygCallOptions } from '../types/payg.types';
import { continuationPaygCall, isStoppedReading } from '../utilities/long-input.utility';
import { ChatSurface } from '../../../common/enums/chat-surface.enum';
import { MODE_HISTORY_MESSAGE_LIMIT } from '../constants/chat-context-gateway.constants';
import { QualityCheckManager } from './quality-check.manager';
import { ResearchEnricherManager } from './research-enricher.manager';
import { injectResearchEvidenceIntoContext } from '../utilities/research-prompt.utility';
import { userFacingErrorText } from '../utilities/provider-http-failure.utility';
import { PROVIDER_REQUEST_FAILED_MESSAGE } from '../constants/provider-credit.constants';

@Injectable()
export class EscalationChainManager {
  private readonly logger = new Logger(EscalationChainManager.name);

  constructor(
    private readonly chatExecutionManager: ChatExecutionManager,
    private readonly chatContextGateway: ChatContextGatewayManager,
    private readonly chatMessagesRepository: ChatMessagesRepository,
    private readonly chatStreamService: ChatStreamService,
    private readonly qualityCheckManager: QualityCheckManager,
    private readonly researchEnricherManager: ResearchEnricherManager,
    private readonly mediaFinalStep?: MediaFinalStepManager,
    // Reads a file a tier cannot hold in parts and continues a cut tier answer (ADR-231). Optional so hand-built
    // specs keep their shape; without it a tier answers from the shared fitted cut, as before.
    @Optional() private readonly longIo?: SurfaceLongIoManager,
    // A tier that only promised a search, or asked for more research, is finished like chat (ADR-227, ADR-244).
    @Optional() private readonly promisedSearch?: SurfacePromisedSearchManager,
  ) {}

  async executeEscalationChain(
    userId: string,
    threadId: string,
    content: string,
    chain: EscalationChainStep[],
    fileIds?: string[],
    researchMode?: ResearchMode,
    userToken?: string,
    researchProviderId?: string,
    pluginRefs?: readonly PluginRef[],
    platformCards?: boolean,
  ): Promise<EscalationChainResponse> {
    this.logger.log(
      `executeEscalationChain: queuing ${String(chain.length)}-step chain in thread ${threadId}`,
    );

    const userMessage = await this.storeUserMessage(
      threadId,
      content,
      fileIds,
      pluginRefs,
      platformCards,
    );

    void runInMediaTurn(this.mediaFinalStep, threadId, () =>
      this.executeInBackground(
        userId,
        threadId,
        content,
        chain,
        fileIds,
        researchMode,
        userToken,
        researchProviderId,
      ),
    );

    return { messageId: userMessage.id, threadId, prompt: content };
  }

  private async executeInBackground(
    userId: string,
    threadId: string,
    content: string,
    chain: EscalationChainStep[],
    fileIds?: string[],
    researchMode?: ResearchMode,
    userToken?: string,
    researchProviderId?: string,
  ): Promise<void> {
    try {
      const built = await this.buildContext(userId, threadId, fileIds);
      const { threadSettings } = built;
      // Enrich ONCE at the chain level — every step sees the same evidence
      // block prepended to the shared system prompt.
      const enrichment = await this.researchEnricherManager.enrichForOrchestration({
        threadId,
        mode: researchMode,
        query: content,
        userToken: userToken ?? '',
        // Escalation used to stop here without it, so the user's chosen
        // provider was ignored in this lab alone while the transcript still
        // named it. Every other orchestration manager passes it.
        providerId: researchProviderId,
      });
      // Videos among the search results are read and attached for every model (ADR-271).
      const context = await this.chatContextGateway.withSearchLinks({
        context: injectResearchEvidenceIntoContext(built.context, enrichment.systemPrompt),
        userId,
        threadId,
        question: content,
        urls: enrichment.transcript?.sources.map((source) => source.url) ?? [],
        settings: threadSettings,
      });
      const result = await this.runChain(
        threadId,
        content,
        chain,
        context,
        threadSettings,
        // One evidence workspace for the whole chain: every tier shares its searches and limits.
        searchRunFor(userId, threadId, resolveContextTurnText(content, context), {
          researchMode,
          userToken,
          providerId: researchProviderId,
          transcript: enrichment.transcript,
        }),
      );
      const final = await this.mediaFinalStep?.finalize({
        context,
        threadSettings,
        provider: result.finalProvider,
        model: result.finalModel,
        ledgerContext: TokenLedgerContext.ESCALATION_CHAIN,
        answer: result.finalAnswer,
      });
      await this.storeChainResult(
        threadId,
        result,
        enrichment.transcript,
        final,
        context.attachmentMemory,
        context,
      );

      this.announceDone(threadId, result);
    } catch (error: unknown) {
      const msg = userFacingErrorText(error, PROVIDER_REQUEST_FAILED_MESSAGE);
      this.logger.error(`executeInBackground: escalation chain failed — ${msg}`);
      this.safeEmitStage(threadId, {
        label: 'Escalation failed',
        status: OrchestrationStageStatus.ERROR,
        detail: msg,
        stageId: 'escalation:error',
      });
      this.chatStreamService.emitError(threadId, `Escalation chain failed: ${msg}`);
      try {
        await this.storeErrorMessage(threadId, msg);
      } catch (storeError: unknown) {
        const storeMsg = storeError instanceof Error ? storeError.message : 'Unknown store error';
        this.logger.error(`executeInBackground: failed to store error message — ${storeMsg}`);
      }
    }
  }

  /** The run's last log line, stage and stream frame. */
  private announceDone(threadId: string, result: EscalationChainResult): void {
    this.logger.log(
      `executeInBackground: escalation done — stepUsed=${String(result.stepUsed)}/${String(result.totalSteps)} status=${result.status}`,
    );
    this.safeEmitStage(threadId, {
      label: 'Complete',
      status: OrchestrationStageStatus.COMPLETED,
      detail: `Resolved at tier ${String(result.stepUsed)}/${String(result.totalSteps)} (${result.finalProvider}/${result.finalModel})`,
      stageId: 'escalation:complete',
    });
    this.chatStreamService.emitCompletion(threadId, result.finalProvider, result.finalModel);
  }

  /**
   * The same bundle a chat turn gets, from the one place that builds it.
   *
   * This method used to be eighteen lines, copied byte-for-byte into the
   * consensus and escalation managers beside it. Three copies meant any fix to
   * what a mode can see had to be made three times, and a fourth mode simply
   * did without.
   */
  private async buildContext(
    userId: string,
    threadId: string,
    fileIds?: string[],
  ): Promise<{ context: AssembledContext; threadSettings: ThreadSettings | undefined }> {
    const bundle = await this.chatContextGateway.build({
      userId,
      threadId,
      surface: ChatSurface.ESCALATION,
      historyLimit: MODE_HISTORY_MESSAGE_LIMIT,
      ...(fileIds !== undefined ? { fileIds } : {}),
    });
    return { context: bundle.context, threadSettings: bundle.threadSettings };
  }

  private async runChain(
    threadId: string,
    content: string,
    chain: EscalationChainStep[],
    context: AssembledContext,
    threadSettings: ThreadSettings | undefined,
    searchRun?: SurfacePromisedSearchRun,
  ): Promise<EscalationChainResult> {
    const stepResults: EscalationStepResult[] = [];
    const runKey = randomUUID();

    for (let i = 0; i < chain.length; i++) {
      const step = chain.at(i);
      if (!step) {
        continue;
      }

      const stepNumber = i + 1;
      const stageId = `escalation:tier:${String(stepNumber)}`;
      this.safeEmitStage(threadId, {
        label: `Tier ${String(stepNumber)}/${String(chain.length)} dispatched`,
        status: OrchestrationStageStatus.ACTIVE,
        detail: `${step.provider}/${step.model}`,
        stageId,
      });
      const stepResult = await this.executeStep(
        stepNumber,
        step,
        content,
        context,
        threadSettings,
        runKey,
        searchRun,
      );
      stepResults.push(stepResult);
      const tierStatus =
        stepResult.errorMessage === null
          ? OrchestrationStageStatus.COMPLETED
          : OrchestrationStageStatus.ERROR;
      this.safeEmitStage(threadId, {
        label: `Tier ${String(stepNumber)}/${String(chain.length)} returned`,
        status: tierStatus,
        detail: `${step.provider}/${step.model} — quality ${String(stepResult.qualityScore.toFixed(2))}`,
        stageId,
      });

      if (stepResult.passed) {
        return this.buildPassedResult(stepResult, stepNumber, chain.length, stepResults);
      }
      // The user pressed Stop while this tier was reading: no later tier is run.
      if (stepResult.errorMessage === MEDIA_STOPPED_TEXT) {
        break;
      }

      this.logger.log(
        `runChain: step ${String(stepNumber)} quality score ${String(stepResult.qualityScore.toFixed(2))} below threshold — escalating`,
      );
      if (stepNumber < chain.length) {
        this.safeEmitStage(threadId, {
          label: 'Escalating',
          status: OrchestrationStageStatus.ACTIVE,
          detail: `Tier ${String(stepNumber)} below threshold; escalating to tier ${String(stepNumber + 1)}`,
          stageId: `escalation:escalate:${String(stepNumber)}`,
        });
      }
    }

    const lastStep = chain.at(stepResults.length - 1);

    return {
      finalAnswer: this.selectBestAnswer(stepResults),
      stepUsed: stepResults.length,
      totalSteps: chain.length,
      escalated: chain.length > 1,
      status: EscalationChainStatus.EXHAUSTED,
      stepResults,
      finalProvider: lastStep?.provider ?? 'unknown',
      finalModel: lastStep?.model ?? 'unknown',
    };
  }

  private selectBestAnswer(stepResults: EscalationStepResult[]): string {
    const successful = stepResults.filter((r) => r.errorMessage === null && r.content !== null);
    if (successful.length === 0) {
      return 'All escalation steps failed to produce a valid response';
    }
    const best = successful.reduce((prev, cur) =>
      cur.qualityScore > prev.qualityScore ? cur : prev,
    );
    return best.content ?? 'No content available';
  }

  private buildPassedResult(
    passedStepResult: EscalationStepResult,
    stepUsed: number,
    totalSteps: number,
    stepResults: EscalationStepResult[],
  ): EscalationChainResult {
    const status =
      stepUsed === 1 ? EscalationChainStatus.SINGLE_STEP : EscalationChainStatus.RESOLVED_AT_STEP;

    return {
      finalAnswer: passedStepResult.content ?? '',
      stepUsed,
      totalSteps,
      escalated: stepUsed > 1,
      status,
      stepResults,
      finalProvider: passedStepResult.provider,
      finalModel: passedStepResult.model,
    };
  }

  private async executeStep(
    stepNumber: number,
    step: EscalationChainStep,
    content: string,
    context: AssembledContext,
    threadSettings: ThreadSettings | undefined,
    runKey?: string,
    searchRun?: SurfacePromisedSearchRun,
  ): Promise<EscalationStepResult> {
    const startTime = Date.now();
    try {
      const llmResponse = await this.answerTier(
        step,
        context,
        threadSettings,
        `${runKey ?? randomUUID()}:T${String(stepNumber)}`,
        searchRun,
      );
      if (isStoppedReading(llmResponse)) {
        return this.stoppedStep(stepNumber, step, startTime);
      }

      const qualityResult = this.qualityCheckManager.checkResponseQuality(
        llmResponse.content,
        content,
        threadSettings,
      );

      const threshold = step.qualityThreshold ?? DEFAULT_QUALITY_THRESHOLD;
      const passed = qualityResult.score >= threshold;

      this.logger.debug(
        `executeStep: step ${String(stepNumber)} ${step.provider}/${step.model} score=${String(qualityResult.score.toFixed(2))} threshold=${String(threshold)} passed=${String(passed)}`,
      );

      return {
        step: stepNumber,
        provider: step.provider,
        model: step.model,
        content: llmResponse.content,
        qualityScore: qualityResult.score,
        passed,
        latencyMs: llmResponse.latencyMs,
        errorMessage: null,
      };
    } catch (error: unknown) {
      const errorMessage = userFacingErrorText(error, PROVIDER_REQUEST_FAILED_MESSAGE);
      this.logger.warn(
        `executeStep: step ${String(stepNumber)} ${step.provider}/${step.model} failed — ${errorMessage}`,
      );
      return {
        step: stepNumber,
        provider: step.provider,
        model: step.model,
        content: null,
        qualityScore: 0,
        passed: false,
        latencyMs: Date.now() - startTime,
        errorMessage,
      };
    }
  }

  /**
   * One tier's answer: its files read in parts when its window cannot hold them, a promised or requested search run,
   * and a cut answer continued before the quality check judges it, so a tier is not escalated past only because its
   * answer was cut or unfinished (ADR-231, ADR-227).
   */
  private async answerTier(
    step: EscalationChainStep,
    context: AssembledContext,
    threadSettings: ThreadSettings | undefined,
    requestKey: string,
    searchRun?: SurfacePromisedSearchRun,
  ): Promise<LlmResponse> {
    const call = async (
      callContext: AssembledContext,
      paygCall: PaygCallOptions,
    ): Promise<LlmResponse> =>
      this.chatExecutionManager.callProvider(
        step.provider,
        step.model,
        callContext,
        Date.now(),
        false,
        threadSettings,
        undefined,
        undefined,
        TokenLedgerContext.ESCALATION_CHAIN,
        paygCall,
      );
    const tierCall = {
      surface: PaygSurface.ORCHESTRATION,
      workflow: PAYG_WORKFLOW_ESCALATION_CHAIN,
    };
    const continuation = (followUp: AssembledContext): Promise<LlmResponse> =>
      call(followUp, continuationPaygCall(tierCall, ''));
    if (this.longIo === undefined) {
      return this.answerAndSearch(context, searchRun, tierCall, call, continuation);
    }
    const lane = { laneId: requestKey, provider: step.provider, model: step.model };
    const read = await this.longIo.read({
      context,
      provider: step.provider,
      model: step.model,
      threadSettings,
      policy: LongIoPolicy.FULL,
      ledgerContext: TokenLedgerContext.ESCALATION_CHAIN,
      requestKey,
      lane,
    });
    if (read.answer !== null && isStoppedReading(read.answer)) {
      return read.answer;
    }
    return this.longIo.finish({
      // An answer written part by part is already whole.
      response:
        read.answer ??
        (await this.answerAndSearch(read.context, searchRun, tierCall, call, continuation)),
      context: read.context,
      policy: LongIoPolicy.FULL,
      lane,
      next: continuation,
    });
  }

  /** The tier's call, then the search it promised or asked for, when this run may use the web. */
  private async answerAndSearch(
    context: AssembledContext,
    run: SurfacePromisedSearchRun | undefined,
    tierCall: PaygCallOptions,
    call: (callContext: AssembledContext, paygCall: PaygCallOptions) => Promise<LlmResponse>,
    again: (followUp: AssembledContext) => Promise<LlmResponse>,
  ): Promise<LlmResponse> {
    if (this.promisedSearch === undefined || run === undefined) {
      return call(context, tierCall);
    }
    const asked = await this.promisedSearch.offer(context, run);
    const response = await call(asked, tierCall);
    return this.promisedSearch.finish({ response, context: asked, run, again });
  }

  /** A tier the user stopped while it was reading: nothing was answered and nothing further is run. */
  private stoppedStep(
    stepNumber: number,
    step: EscalationChainStep,
    startTime: number,
  ): EscalationStepResult {
    return {
      step: stepNumber,
      provider: step.provider,
      model: step.model,
      content: null,
      qualityScore: 0,
      passed: false,
      latencyMs: Date.now() - startTime,
      errorMessage: MEDIA_STOPPED_TEXT,
    };
  }

  private async storeUserMessage(
    threadId: string,
    content: string,
    fileIds?: string[],
    pluginRefs?: readonly PluginRef[],
    platformCards?: boolean,
  ): Promise<{ id: string }> {
    const stored = {
      ...(fileIds && fileIds.length > 0 ? { fileIds } : {}),
      ...pluginRefsMetadata(pluginRefs, platformCards),
    };
    const metadata = Object.keys(stored).length > 0 ? stored : undefined;
    return this.chatMessagesRepository.create({ threadId, role: 'USER', content, metadata });
  }

  private async storeChainResult(
    threadId: string,
    result: EscalationChainResult,
    researchTranscript: ResearchTranscript | null,
    final?: MediaFinalStepResult,
    memory?: readonly AttachmentMemoryPart[],
    context?: AssembledContext,
  ): Promise<void> {
    const research = surfaceResearchMetaPart(researchTranscript);
    const saved = await this.chatMessagesRepository.create({
      threadId,
      role: 'ASSISTANT',
      content: linkableAnswer(final?.content ?? result.finalAnswer, research),
      provider: result.finalProvider,
      model: result.finalModel,
      usedFallback: false,
      metadata: {
        escalationChain: true,
        stepUsed: result.stepUsed,
        totalSteps: result.totalSteps,
        escalated: result.escalated,
        status: result.status,
        stepResults: result.stepResults,
        finalProvider: result.finalProvider,
        finalModel: result.finalModel,
        ...labToolMetaPart(final ?? {}, context),
        ...attachmentMemoryMetaPart(memory),
        ...research,
      },
    });
    void this.mediaFinalStep?.linkSaved(final, threadId, saved.id);
  }

  private async storeErrorMessage(threadId: string, errorMsg: string): Promise<void> {
    await this.chatMessagesRepository.create({
      threadId,
      role: 'ASSISTANT',
      content: `Escalation chain failed: ${errorMsg}`,
      provider: 'escalation',
      model: 'chain',
      usedFallback: false,
      metadata: { escalationChain: true, error: true },
    });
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
}
