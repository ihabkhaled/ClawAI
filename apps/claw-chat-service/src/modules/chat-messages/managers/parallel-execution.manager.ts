import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import { PaygSurface, TokenLedgerContext } from '@claw/shared-types';
import type { MediaGenerationRef } from '../types/media-tools.types';
import {
  keepLaneMedia,
  runCollectingMedia,
  withPictureCard,
} from '../utilities/lane-media.utility';
import type { PaygHold } from '@claw/shared-entitlements';
import { randomUUID } from 'node:crypto';
import {
  CompareJudgeState,
  ProgressActorType,
  ResearchMode,
  StreamEventType,
} from '../../../common/enums';
import { IMAGE_PROVIDER_PREFIX } from '../../../common/constants';
import { ChatExecutionManager } from './chat-execution.manager';
import { runAsAnswerLane } from '../utilities/turn-charge.utility';
import { pluginRefsMetadata } from '../utilities/plugin-refs.utility';
import type { PluginRef } from '../types/plugin-tools.types';
import { ChatContextGatewayManager } from './chat-context-gateway.manager';
import { SurfaceLongIoManager } from './surface-long-io.manager';
import { SurfacePromisedSearchManager } from './surface-promised-search.manager';
import { searchRunFor } from '../utilities/surface-search-run.utility';
import type { SurfacePromisedSearchRun } from '../types/surface-promised-search.types';
import { LongIoPolicy } from '../../../common/enums/long-io-policy.enum';
import type { LongInputResult, LongLane } from '../types/long-input.types';
import type { SurfaceFit } from '../types/surface-long-io.types';
import type { StreamContext } from '../types/stream-execution.types';
import type { PaygCallOptions } from '../types/payg.types';
import { continuationPaygCall, isStoppedReading } from '../utilities/long-input.utility';
import { MEDIA_STOPPED_TEXT } from '../constants/media-tools.constants';
import { AttachmentDeliveryManager } from './attachment-delivery.manager';
import { ChatSurface } from '../../../common/enums/chat-surface.enum';
import { MODE_HISTORY_MESSAGE_LIMIT } from '../constants/chat-context-gateway.constants';
import { CompareJudgeManager } from './compare-judge.manager';
import { ResearchEnricherManager } from './research-enricher.manager';
import { ChatMessagesRepository } from '../repositories/chat-messages.repository';
import { ChatStreamService } from '../services/chat-stream.service';
import { FileDeliveryRecordService } from '../services/file-delivery-record.service';
import { FileDeliveryMode } from '../../../common/enums/file-delivery-mode.enum';
import { VISION_CAPABLE_PROVIDERS } from '../constants/file-delivery.constants';
import { type FileDeliveryEntry } from '../types/file-delivery.types';
import { type FileDeliveryRecordInput } from '../types/file-delivery-record.types';
import {
  type CompareJudgeRunInput,
  type CompareLaneSlot,
  type ParallelCriticConfig,
  type ParallelJudgeConfig,
  type ParallelModelResponse,
  type ParallelModelTarget,
  type ParallelResearchOptions,
  type ParallelResponse,
} from '../types/parallel.types';
import { type ResearchEnrichResult } from '../types/research-enricher.types';
import {
  type ResearchTranscript,
  type ResearchTranscriptSource,
} from '../types/research-transcript.types';
import { type LlmResponse, type ThreadSettings } from '../types/execution.types';
import { type AssembledContext } from '../types/context.types';
import {} from '../../../generated/prisma';
import { AppConfig } from '../../../app/config/app.config';
import { buildFileDeliveryEntries } from '../../../common/utilities';
import { resolveLaneJudgeState } from '../utilities/compare-judge.utility';
import {
  LANE_IMPLAUSIBLY_SHORT_REPLY_CODE,
  LANE_IMPLAUSIBLY_SHORT_REPLY_MESSAGE,
} from '../constants/implausible-lane-reply.constants';
import { isImplausiblyShortLaneReply } from '../utilities/implausible-lane-reply.utility';
import { linkMedia } from '../utilities/media-gateway.utility';
import { trackBackgroundRun } from '../utilities/background-run.utility';
import { buildMediaMetaPart, mediaGenerationsField } from '../utilities/media-metadata.utility';
import { linkableAnswer, surfaceResearchMetaPart } from '../utilities/stored-citations.utility';
import { markCarried } from '../utilities/attachment-delivery.utility';
import {
  buildFileDeliveryMetaPart,
  buildStoppedMetaPart,
} from '../utilities/answer-outcome-metadata.utility';
import { imageMaskRefusalMetaPart } from '../utilities/image-mask-refusal.utility';
import { buildVendorToolsMetaPart } from '../utilities/assistant-metadata.utility';
import { buildPluginMetaPart } from '../utilities/plugin-metadata.utility';
import { researchChoiceFields } from '../utilities/user-message-metadata.utility';
import { responseAttachmentMemory } from '../utilities/attachment-memory.utility';
import { injectResearchEvidenceIntoContext } from '../utilities/research-prompt.utility';
import { BusinessException, LaneTimeoutError } from '../../../common/errors';
import {
  redactProviderText,
  userFacingErrorText,
} from '../utilities/provider-http-failure.utility';
import { PROVIDER_REQUEST_FAILED_MESSAGE } from '../constants/provider-credit.constants';
import {
  PAYG_COMPARE_ALL_OR_NOTHING_CODE,
  PAYG_WORKFLOW_COMPARE_LANE,
} from '../constants/payg.constants';
import type { InputJsonValue } from '../../../common/types/database-json.types';

@Injectable()
export class ParallelExecutionManager {
  private readonly logger = new Logger(ParallelExecutionManager.name);
  private readonly timeoutMs: number;

  constructor(
    private readonly chatExecutionManager: ChatExecutionManager,
    private readonly chatContextGateway: ChatContextGatewayManager,
    private readonly compareJudgeManager: CompareJudgeManager,
    private readonly chatMessagesRepository: ChatMessagesRepository,
    private readonly chatStreamService: ChatStreamService,
    private readonly researchEnricherManager: ResearchEnricherManager,
    private readonly fileDeliveryRecordService: FileDeliveryRecordService,
    // Resolves each lane's attachments against that lane's own model (ADR-120).
    // Optional so hand-built specs keep their shape; without it a lane falls
    // back to the provider-level classifier.
    @Optional() private readonly attachmentDelivery?: AttachmentDeliveryManager,
    // Reads a file a lane cannot hold in parts and continues a cut lane answer (ADR-231). Optional so hand-built
    // specs keep their shape; without it a lane answers from the shared fitted cut, as before.
    @Optional() private readonly longIo?: SurfaceLongIoManager,
    // Finishes a search a lane only promised (ADR-227, rule 59). Optional for the same reason.
    @Optional() private readonly promisedSearch?: SurfacePromisedSearchManager,
  ) {
    this.timeoutMs = AppConfig.get().OLLAMA_GENERATE_TIMEOUT_MS;
  }

  async executeParallel(
    userId: string,
    threadId: string,
    content: string,
    models: ParallelModelTarget[],
    judgeConfig: ParallelJudgeConfig,
    criticConfig: ParallelCriticConfig,
    fileIds?: string[],
    researchOptions?: ParallelResearchOptions,
    pluginRefs?: readonly PluginRef[],
    platformCards?: boolean,
  ): Promise<ParallelResponse> {
    this.logger.log(
      `executeParallel: queuing ${String(models.length)} models in thread ${threadId}`,
    );
    this.chatStreamService.emitRequestAccepted(threadId);

    const userMessage = await this.storeUserMessage(
      threadId,
      content,
      judgeConfig,
      fileIds,
      pluginRefs,
      platformCards,
      researchOptions,
    );

    void trackBackgroundRun(threadId, () =>
      this.executeInBackground(
        userId,
        threadId,
        userMessage.id,
        content,
        models,
        judgeConfig,
        criticConfig,
        fileIds,
        researchOptions,
      ),
    );

    return {
      messageId: userMessage.id,
      threadId,
      prompt: content,
      responses: [],
      totalLatencyMs: 0,
      completedCount: 0,
      failedCount: 0,
      judgeEnabled: judgeConfig.enabled,
      judgeModel: judgeConfig.model,
    };
  }

  private async executeInBackground(
    userId: string,
    threadId: string,
    parallelGroupId: string,
    userMessageContent: string,
    models: ParallelModelTarget[],
    judgeConfig: ParallelJudgeConfig,
    criticConfig: ParallelCriticConfig,
    fileIds?: string[],
    researchOptions?: ParallelResearchOptions,
  ): Promise<void> {
    try {
      this.chatStreamService.emitProgressStage(threadId, StreamEventType.RESPONSE_STREAMING, {
        label: 'Launching comparison',
        description: `${String(models.length)} models are being executed in parallel.`,
        actorType: ProgressActorType.SYSTEM,
        actorName: 'Parallel compare',
      });
      const { context, threadSettings } = await this.buildContext(
        userId,
        threadId,
        models,
        fileIds,
      );
      const { context: enrichedContext, transcript: researchTranscript } =
        await this.applyResearchEnrichment(context, userMessageContent, researchOptions, threadId);
      // Videos among the search results are read and attached for every lane (ADR-271).
      const laneContext = await this.chatContextGateway.withSearchLinks({
        // The shared research already searched for this question: no lane pays for the vendor's search again.
        context:
          researchTranscript === null
            ? enrichedContext
            : { ...enrichedContext, ownSearchRan: true },
        userId,
        threadId,
        question: userMessageContent,
        urls: researchTranscript?.sources.map((source) => source.url) ?? [],
        settings: threadSettings,
      });
      const responsesRaw = await this.underRunStop(threadId, async () => {
        // Each lane's files are fitted to ITS window first (no model is called), so each hold is sized for what
        // that lane will be sent.
        const fits = await this.fitLanes(models, laneContext, threadSettings);
        // EDGE CASE E2 - all-or-nothing. Every lane is reserved before a single
        // provider is called. Reserving lazily per lane would let a five-model
        // comparison spend on two lanes and then render three "insufficient
        // credit" columns, which is not a comparison and is not refundable
        // either: the two that ran really were paid for.
        const laneHolds = await this.reserveAllLanes(
          models,
          laneContext,
          parallelGroupId,
          fits.map((fit) => fit.context),
        );
        // The reservation above is the E2 affordability check. A lane that must read first gives its hold back,
        // so its part calls have that credit to spend, and its answer reserves from what it is really sent.
        const answerHolds = await this.releaseHoldsOfReadingLanes(laneHolds, fits);
        return this.executeAllModels(
          userId,
          models,
          laneContext,
          threadSettings,
          judgeConfig,
          criticConfig,
          parallelGroupId,
          threadId,
          answerHolds,
          fileIds,
          fits,
          // One evidence workspace for the run: lanes share its searches and limits (ADR-244).
          searchRunFor(userId, threadId, userMessageContent, {
            researchMode: researchOptions?.mode,
            userToken: researchOptions?.userToken,
            providerId: researchOptions?.providerId,
            transcript: researchTranscript,
          }),
        );
      });
      // Replay the shared enricher transcript onto every lane response so the
      // assistant message metadata carries it for FE rendering + analytics.
      const responses = this.applyTranscriptToResponses(responsesRaw, researchTranscript);
      await this.storeAssistantMessages(userId, threadId, parallelGroupId, responses);
      const completed = responses.filter((r) => r.status === 'completed').length;
      this.logger.log(
        `executeInBackground: done — ${String(completed)}/${String(responses.length)} completed`,
      );
      this.chatStreamService.emitCompletion(threadId, 'parallel', 'parallel');
    } catch (error: unknown) {
      const msg = userFacingErrorText(error, PROVIDER_REQUEST_FAILED_MESSAGE);
      this.logger.error(`executeInBackground: failed — ${msg}`);
      await this.storeRunFailure(userId, threadId, parallelGroupId, msg, judgeConfig);
      this.chatStreamService.emitError(threadId, `Parallel execution failed: ${msg}`);
    }
  }

  /**
   * Writes the one failed row of a run. It must never throw: nothing awaits the background task, and the write
   * fails again when the failure was that the user deleted the thread, which used to end the whole process.
   */
  private async storeRunFailure(
    userId: string,
    threadId: string,
    parallelGroupId: string,
    msg: string,
    judgeConfig: ParallelJudgeConfig,
  ): Promise<void> {
    try {
      await this.storeAssistantMessages(userId, threadId, parallelGroupId, [
        {
          ...this.buildFailedResponse('system', 'parallel', `Parallel execution failed: ${msg}`),
          judgeEnabled: judgeConfig.enabled,
          judgeModel: judgeConfig.model,
          judgeDisplayName: judgeConfig.model,
          judgeState: judgeConfig.enabled ? CompareJudgeState.SKIPPED : CompareJudgeState.NONE,
          judgeErrorState: judgeConfig.enabled ? CompareJudgeState.SKIPPED : null,
          judgeDialogAvailable: false,
          judgeReview: null,
        },
      ]);
    } catch (storeError: unknown) {
      const reason = storeError instanceof Error ? storeError.name : 'unknown error';
      this.logger.error(`executeInBackground: failure not stored, thread=${threadId} (${reason})`);
    }
  }

  /**
   * Holds credit for every lane, or for none of them.
   *
   * The first refusal unwinds every hold already taken and raises one 402 for
   * the whole run. Releasing is not best-effort tidying: an abandoned hold is
   * the user's own money, parked and unusable until the sweeper reclaims it a
   * quarter of an hour later.
   */
  private async reserveAllLanes(
    models: ParallelModelTarget[],
    context: AssembledContext,
    parallelGroupId: string,
    laneContexts?: readonly AssembledContext[],
  ): Promise<PaygHold[]> {
    const holds: PaygHold[] = [];
    for (const [index, target] of models.entries()) {
      try {
        holds.push(
          await this.chatExecutionManager.reserveCompareLane({
            provider: target.provider,
            model: target.model,
            context: laneContexts?.at(index) ?? context,
            requestId: `${parallelGroupId}:${PAYG_WORKFLOW_COMPARE_LANE}:${String(index)}:${randomUUID()}`,
          }),
        );
      } catch (error: unknown) {
        await this.releaseLanes(holds);
        throw this.toCompareCreditRefusal(error, index, models.length);
      }
    }
    return holds;
  }

  /** The whole run under the thread's Stop key, so a Stop ends the lanes' reading and continuations. */
  private underRunStop<T>(threadId: string, work: () => Promise<T>): Promise<T> {
    return this.longIo === undefined ? work() : this.longIo.underStop(threadId, work);
  }

  /** Each lane's view of the shared context, fitted to that lane's own window. */
  private async fitLanes(
    models: ParallelModelTarget[],
    context: AssembledContext,
    threadSettings: ThreadSettings | undefined,
  ): Promise<SurfaceFit[]> {
    const longIo = this.longIo;
    if (longIo === undefined) {
      return models.map(() => ({ context, threadSettings }));
    }
    return Promise.all(
      models.map(async (target) =>
        longIo.fit({
          context,
          provider: target.provider,
          model: target.model,
          threadSettings,
          policy: LongIoPolicy.FULL,
        }),
      ),
    );
  }

  /**
   * Hands back the hold of every lane with a file to read in parts, all before any lane starts. Kept through the
   * reading, the holds would park the credit the part calls need, be sized for the cut file rather than for what the
   * answer is sent, and could expire (PAYG_RESERVATION_TTL_MS). A lane with no hold reserves at its own call.
   */
  private async releaseHoldsOfReadingLanes(
    holds: readonly PaygHold[],
    fits: readonly SurfaceFit[],
  ): Promise<Array<PaygHold | undefined>> {
    const kept: Array<PaygHold | undefined> = [];
    for (const [index, hold] of holds.entries()) {
      const reads =
        this.longIo !== undefined && (fits.at(index)?.context.oversizedFiles ?? []).length > 0;
      if (reads) {
        await this.chatExecutionManager.releaseCompareLane(hold);
      }
      kept.push(reads ? undefined : hold);
    }
    return kept;
  }

  private async releaseLanes(holds: PaygHold[]): Promise<void> {
    for (const hold of holds) {
      await this.chatExecutionManager.releaseCompareLane(hold);
    }
  }

  /**
   * Names the shortfall instead of reporting the last lane's error.
   *
   * "Model 4 of 5 could not be paid for" is something a user can act on;
   * repeating a bare credit error gives no clue that the run was refused as a
   * whole or how much short it was.
   */
  private toCompareCreditRefusal(error: unknown, index: number, total: number): unknown {
    return !(error instanceof BusinessException) ||
      error.getStatus() !== HttpStatus.PAYMENT_REQUIRED
      ? error
      : new BusinessException(
          `Not enough pay-as-you-go credit to compare ${String(total)} models: lane ${String(index + 1)} could not be funded. No model was run and nothing was charged. Add credit or compare fewer models.`,
          PAYG_COMPARE_ALL_OR_NOTHING_CODE,
          HttpStatus.PAYMENT_REQUIRED,
        );
  }

  private async storeUserMessage(
    threadId: string,
    content: string,
    judgeConfig: ParallelJudgeConfig,
    fileIds?: string[],
    pluginRefs?: readonly PluginRef[],
    platformCards?: boolean,
    research?: ParallelResearchOptions,
  ): Promise<{ id: string }> {
    const metadata = {
      // The research choice, as normal chat stores it: without it a lane reads "web off" and may not search.
      ...researchChoiceFields({
        researchMode: research?.mode,
        researchProviderId: research?.providerId,
      }),
      ...(fileIds && fileIds.length > 0 ? { fileIds } : {}),
      compareJudgeEnabled: judgeConfig.enabled,
      compareJudgeModel: judgeConfig.model,
      ...pluginRefsMetadata(pluginRefs, platformCards),
    };

    return this.chatMessagesRepository.create({
      threadId,
      role: 'USER',
      content,
      metadata: Object.keys(metadata).length > 0 ? metadata : undefined,
    });
  }

  /**
   * The same bundle a chat turn gets, from the one place that builds it.
   *
   * This method used to be eighteen lines, copied byte-for-byte into the
   * consensus and escalation managers beside it. Three copies meant any fix to
   * what a mode can see had to be made three times, and a fourth mode simply
   * did without.
   */
  //
  // Every lane shares one context, so it is budgeted against the SMALLEST
  // lane's real window (`laneTargets`) — rule 51 item 4. It used to name no
  // model at all, so a 1M-token lane and an 8k lane were both budgeted at the
  // conservative 8k fallback.
  private async buildContext(
    userId: string,
    threadId: string,
    models: ParallelModelTarget[],
    fileIds?: string[],
  ): Promise<{ context: AssembledContext; threadSettings: ThreadSettings | undefined }> {
    const bundle = await this.chatContextGateway.build({
      userId,
      threadId,
      surface: ChatSurface.COMPARE,
      historyLimit: MODE_HISTORY_MESSAGE_LIMIT,
      laneTargets: models.map((target) => ({ provider: target.provider, model: target.model })),
      ...(fileIds !== undefined ? { fileIds } : {}),
    });
    return { context: bundle.context, threadSettings: bundle.threadSettings };
  }

  // Compare-mode research enricher. NONE / undefined / empty-token short-
  // circuits to the original context so v1 callers keep working. On any
  // enricher error we log a warning and proceed without evidence — research
  // must NEVER block the parallel run.
  //
  // Dedupe — the enricher is invoked ONCE here, BEFORE the parallel lane
  // fan-out (`executeAllModels`). The resulting transcript is replayed onto
  // every assistant message via `applyTranscriptToResponses`, so all N lanes
  // share the exact same evidence and the user sees the same "Used N web
  // sources" badge whichever lane they look at. We never re-invoke the
  // enricher inside a lane.
  private async applyResearchEnrichment(
    context: AssembledContext,
    userMessageContent: string,
    options: ParallelResearchOptions | undefined,
    threadId: string,
  ): Promise<{ context: AssembledContext; transcript: ResearchTranscript | null }> {
    if (options === undefined) {
      return { context, transcript: null };
    }
    const mode = options.mode ?? ResearchMode.NONE;
    if (mode === ResearchMode.NONE) {
      return { context, transcript: null };
    }
    const trimmedQuery = options.query?.trim() ?? '';
    const finalQuery = trimmedQuery.length > 0 ? trimmedQuery : userMessageContent;
    if (options.userToken.length === 0) {
      this.logger.warn(
        `applyResearchEnrichment: mode=${mode} but no bearer token — skipping enrichment`,
      );
      return {
        context,
        transcript: this.buildSkippedTranscript(mode, finalQuery, 'research.missingBearerToken'),
      };
    }
    const startedAt = Date.now();
    try {
      const result = await this.researchEnricherManager.enrich({
        mode,
        query: finalQuery,
        userAuthHeader: `Bearer ${options.userToken}`,
        threadId,
        userId: context.userId,
        // The second drop point. Without this the search runs on whatever
        // research-service picks, while the UI reports the user's choice.
        providerId: options.providerId,
      });
      const transcript = this.buildTranscriptFromEnricher(
        mode,
        finalQuery,
        result,
        Math.max(1, Date.now() - startedAt),
      );
      return { context: injectResearchEvidenceIntoContext(context, result.evidence), transcript };
    } catch (error) {
      const message = (error as Error).message;
      this.logger.warn(`applyResearchEnrichment: failed mode=${mode} — ${message}`);
      this.chatStreamService.emitError(threadId, `Research enrichment failed: ${message}`);
      return {
        context,
        transcript: this.buildSkippedTranscript(
          mode,
          finalQuery,
          `research.enrichmentFailed:${message}`,
          Math.max(1, Date.now() - startedAt),
        ),
      };
    }
  }

  private buildTranscriptFromEnricher(
    mode: ResearchMode,
    query: string,
    result: ResearchEnrichResult,
    latencyMs: number,
  ): ResearchTranscript {
    const sources: ResearchTranscriptSource[] = result.sources.map((source) => ({
      title: source.title,
      url: source.url,
      ...(source.number !== undefined ? { number: source.number } : {}),
      ...(source.snippet !== undefined ? { snippet: source.snippet } : {}),
      ...(source.extracted !== undefined ? { extracted: source.extracted } : {}),
    }));
    return {
      mode,
      query,
      // The provider that ANSWERED, reported by research-service. This
      // transcript carried no provider at all, so the compare panel showed the
      // requested one from elsewhere in the UI regardless of what ran.
      ...(result.providerId === undefined ? {} : { providerId: result.providerId }),
      ...(result.providerName === undefined ? {} : { providerName: result.providerName }),
      sources,
      latencyMs,
      warnings: [
        ...(result.fallbackUsed === true
          ? [`research.providerFallbackUsed:${result.providerName ?? 'unknown'}`]
          : []),
        // A search that timed out or failed: the answer still comes, with this notice.
        ...(result.warnings ?? []),
      ],
      searchRequestCount: result.searchRequestCount,
      fetchRequestCount: result.fetchRequestCount,
      // On this path every source came from the search engine, and a source
      // counts as READ only once extraction produced text for it. Counting all
      // of them as "sources used" is the claim this replaces.
      pagesRead: sources.filter((source) => source.extracted !== undefined).length,
      linksFound: sources.length,
    };
  }

  private buildSkippedTranscript(
    mode: ResearchMode,
    query: string,
    warning: string,
    latencyMs = 0,
  ): ResearchTranscript {
    return {
      mode,
      query,
      sources: [],
      latencyMs,
      warnings: [warning],
      searchRequestCount: 0,
      fetchRequestCount: 0,
      pagesRead: 0,
      linksFound: 0,
    };
  }

  private applyTranscriptToResponses(
    responses: ParallelModelResponse[],
    transcript: ResearchTranscript | null,
  ): ParallelModelResponse[] {
    return transcript === null
      ? responses
      : responses.map((response) => ({ ...response, researchTranscript: transcript }));
  }

  private async executeAllModels(
    userId: string,
    models: ParallelModelTarget[],
    context: AssembledContext,
    threadSettings: ThreadSettings | undefined,
    judgeConfig: ParallelJudgeConfig,
    criticConfig: ParallelCriticConfig,
    parallelGroupId: string,
    threadId: string,
    laneHolds: ReadonlyArray<PaygHold | undefined>,
    fileIds?: string[],
    fits?: readonly SurfaceFit[],
    searchRun?: SurfacePromisedSearchRun,
  ): Promise<ParallelModelResponse[]> {
    const promises = models.map((target, index) =>
      this.executeWithTimeout(
        target,
        context,
        threadSettings,
        parallelGroupId,
        threadId,
        laneHolds.at(index),
        { index, count: models.length, fit: fits?.at(index), searchRun },
      ),
    );

    const settled = await Promise.allSettled(promises);

    const baseResponses = settled.map((result, index) => {
      if (result.status === 'fulfilled') {
        return result.value;
      }

      const target = models.at(index);
      return this.buildFailedResponse(
        target?.provider ?? 'unknown',
        target?.model ?? 'unknown',
        userFacingErrorText(result.reason, PROVIDER_REQUEST_FAILED_MESSAGE),
      );
    });

    // Every lane has settled before the judge is called: a comparison of the
    // answers that happened to finish first is not a comparison.
    return this.applyJudgeToResponses(
      {
        userId,
        threadId,
        parallelGroupId,
        context,
        judgeConfig,
        criticConfig,
        ...(fileIds === undefined ? {} : { fileIds }),
      },
      baseResponses,
    );
  }

  /**
   * One comparative judge call for the whole run (ADR-116).
   *
   * This used to run the single-lane referee once per lane, so every lane got
   * its own score from its own call and the scores could not be compared. The
   * comparative judge sees every completed answer together and returns one
   * ranking on one scale; each lane then carries that shared verdict.
   */
  private async applyJudgeToResponses(
    run: CompareJudgeRunInput,
    responses: ParallelModelResponse[],
  ): Promise<ParallelModelResponse[]> {
    if (!run.judgeConfig.enabled) {
      return responses.map((response) => ({
        ...response,
        judgeEnabled: false,
        judgeModel: null,
        judgeDisplayName: null,
        judgeState: CompareJudgeState.NONE,
        judgeErrorState: null,
        judgeDialogAvailable: false,
        judgeReview: null,
      }));
    }

    const verdict = await this.compareJudgeManager.judge({
      userId: run.userId,
      threadId: run.threadId,
      runId: run.parallelGroupId,
      judgeModel: run.judgeConfig.model,
      critic: run.criticConfig,
      ...(run.fileIds === undefined ? {} : { fileIds: run.fileIds }),
      instructions: run.context.systemPrompt,
      laneContext: run.context,
      lanes: responses.flatMap((response, laneIndex) =>
        response.status === 'completed'
          ? [
              {
                laneIndex,
                provider: response.provider,
                model: response.model,
                content: response.content,
                ...(response.attachmentDelivery === undefined
                  ? {}
                  : { attachmentDelivery: response.attachmentDelivery }),
              },
            ]
          : [],
      ),
    });

    return responses.map((response, laneIndex) => {
      const { judgeState, judgeErrorState } = resolveLaneJudgeState(
        response.status === 'completed',
        verdict,
      );
      return {
        ...response,
        compareLaneIndex: laneIndex,
        compareJudge: verdict,
        judgeEnabled: true,
        judgeModel: run.judgeConfig.model,
        judgeDisplayName: verdict.judgeModel,
        judgeState,
        judgeErrorState,
        // The per-lane referee dialog belongs to the chat judge. Compare's
        // explanation is the shared ranking and its rationale.
        judgeDialogAvailable: false,
        judgeReview: null,
      };
    });
  }

  private async executeWithTimeout(
    target: ParallelModelTarget,
    context: AssembledContext,
    threadSettings: ThreadSettings | undefined,
    parallelGroupId: string,
    threadId: string,
    laneHold: PaygHold | undefined,
    slot?: CompareLaneSlot,
  ): Promise<ParallelModelResponse> {
    // Reading comes before the lane's clock starts: it has its own bounds (parts, parallelism, Stop). The clock
    // times the first answer only; continuing a cut answer is bounded by its own rounds.
    const read = await this.readLaneInput(target, context, threadSettings, parallelGroupId, slot);
    // A lane nobody waits for must stop generating (2026-11-29): the timeout
    // aborts the lane's provider request, which used to run on to completion
    // and bill the whole answer after the lane was already shown as timed out.
    const laneAbort = new AbortController();
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      // A picture lane only asks image-service to start, under that request's own limit. Giving up on it
      // here would lose the id of a picture that is being made and billed, and with it the card.
      if (target.provider.startsWith(IMAGE_PROVIDER_PREFIX)) return;
      timeoutHandle = setTimeout(() => {
        reject(new Error(`Model execution timeout after ${String(this.timeoutMs)}ms`));
        laneAbort.abort(new LaneTimeoutError(this.timeoutMs));
      }, this.timeoutMs);
    });
    // Each lane is its own answer: what it bills and makes (a video project) is not shared with the others.
    const made: MediaGenerationRef[] = [];
    const modelPromise = runCollectingMedia(made, () =>
      runAsAnswerLane(`L${String(slot?.index ?? 0)}`, () =>
        this.executeSingleModel(
          target,
          context,
          threadSettings,
          parallelGroupId,
          threadId,
          laneHold,
          read,
          () => clearTimeout(timeoutHandle),
          laneAbort.signal,
          slot?.searchRun,
        ),
      ),
    );

    try {
      return await Promise.race([modelPromise, timeoutPromise]);
    } catch (error: unknown) {
      const isTimeout = error instanceof Error && error.message.includes('Model execution timeout');

      if (isTimeout) {
        this.logger.warn(
          `executeWithTimeout: ${target.provider}/${target.model} timed out after ${String(this.timeoutMs)}ms`,
        );
        return keepLaneMedia(this.buildTimedOutResponse(target.provider, target.model), made);
      }

      throw error;
    } finally {
      if (timeoutHandle !== undefined) {
        clearTimeout(timeoutHandle);
      }
    }
  }

  /**
   * The lane's files as ITS model will see them: whole when they fit its window, else read in parts (notes, or the
   * request carried out on every part, streamed on the lane). A failure keeps the fitted cut, never the lane.
   */
  private async readLaneInput(
    target: ParallelModelTarget,
    context: AssembledContext,
    threadSettings: ThreadSettings | undefined,
    parallelGroupId: string,
    slot: CompareLaneSlot | undefined,
  ): Promise<LongInputResult> {
    const fallback: LongInputResult = { context: slot?.fit?.context ?? context, answer: null };
    if (this.longIo === undefined || slot === undefined) {
      return fallback;
    }
    const lane = this.laneOf(parallelGroupId, target);
    try {
      return await this.longIo.read({
        context,
        fitted: slot.fit,
        provider: target.provider,
        model: target.model,
        threadSettings,
        policy: LongIoPolicy.FULL,
        ledgerContext: TokenLedgerContext.COMPARE,
        requestKey: `${parallelGroupId}:L${String(slot.index)}`,
        readingLanes: slot.count,
        lane,
        stream: { messageId: lane.laneId, laneId: lane.laneId, parallelGroupId },
      });
    } catch (error: unknown) {
      this.logger.warn(
        `readLaneInput: ${target.provider}/${target.model} reading failed, keeping the fitted cut - ${error instanceof Error ? error.message : 'unknown'}`,
      );
      return fallback;
    }
  }

  private laneOf(parallelGroupId: string, target: ParallelModelTarget): LongLane {
    return {
      laneId: `${parallelGroupId}:${target.provider}:${target.model}`,
      provider: target.provider,
      model: target.model,
    };
  }

  /**
   * The lane's answer: the part-by-part result when reading already wrote it, else one stream on the lane; either way
   * an answer the output limit cut is continued on the same lane.
   */
  private async answerLane(
    target: ParallelModelTarget,
    context: AssembledContext,
    threadSettings: ThreadSettings | undefined,
    streamContext: StreamContext,
    laneHold: PaygHold | undefined,
    readAnswer: LlmResponse | null,
    onAnswer: (() => void) | undefined,
    searchRun?: SurfacePromisedSearchRun,
  ): Promise<LlmResponse> {
    const stream = async (
      laneContext: AssembledContext,
      paygCall: PaygCallOptions,
    ): Promise<LlmResponse> =>
      this.chatExecutionManager.streamModelForLane(
        target.provider,
        target.model,
        laneContext,
        Date.now(),
        threadSettings,
        streamContext,
        paygCall,
      );
    const laneCall = { surface: PaygSurface.COMPARE, workflow: PAYG_WORKFLOW_COMPARE_LANE };
    // Each compared model streams on its own lane so the UI can show
    // independent live progress per model. A hold taken before the run began is
    // settled by the chokepoint - finalize on success, release on a throw - so
    // nothing here has to remember to. A lane that read has none: the chokepoint
    // reserves here from the context with the notes in it.
    // A lane with web sources may ask for one more search (ADR-244).
    const asked =
      readAnswer !== null || this.promisedSearch === undefined
        ? context
        : await this.promisedSearch.offer(context, searchRun);
    const first =
      readAnswer ??
      (await stream(asked, {
        ...laneCall,
        threadId: streamContext.threadId,
        ...(laneHold === undefined ? {} : { hold: laneHold }),
      }));
    onAnswer?.();
    const continuation = (): PaygCallOptions =>
      continuationPaygCall(laneCall, streamContext.threadId);
    // A lane that only promised a search runs it and answers again, as normal chat does. A part-by-part answer
    // read the whole file and is never one.
    const answered =
      readAnswer !== null || this.promisedSearch === undefined || searchRun === undefined
        ? first
        : await this.promisedSearch.finish({
            response: first,
            context: asked,
            run: searchRun,
            again: async (followUp) => stream(followUp, continuation()),
          });
    if (this.longIo === undefined) {
      return answered;
    }
    return this.longIo.finish({
      response: answered,
      context,
      policy: LongIoPolicy.FULL,
      lane: { laneId: streamContext.messageId, provider: target.provider, model: target.model },
      next: async (rest) => stream(rest, continuation()),
    });
  }

  /** A lane that answered, as it is stored and shown. A fragment for a long prompt is refused as failed. */
  private async completedLane(
    llmResponse: LlmResponse,
    laneContext: AssembledContext,
    readAnswer: LlmResponse | null,
  ): Promise<ParallelModelResponse> {
    // A fragment for a long prompt is a cut-off stream, not an answer. The
    // lane was settled by the chokepoint already; it is shown as failed.
    const latestUserPrompt =
      [...laneContext.threadMessages].reverse().find((message) => message.role === 'USER')
        ?.content ?? '';
    if (
      isImplausiblyShortLaneReply({
        content: llmResponse.content,
        userPrompt: latestUserPrompt,
        finishReason: llmResponse.finishReason,
      })
    ) {
      throw new BusinessException(
        LANE_IMPLAUSIBLY_SHORT_REPLY_MESSAGE,
        LANE_IMPLAUSIBLY_SHORT_REPLY_CODE,
      );
    }

    // The lane's own record, from the same plan its payload was built from
    // (ADR-120). Resolved here only when the chokepoint produced none. A
    // part-by-part answer read the whole file, so no cut is recorded for it.
    const attachmentDelivery =
      llmResponse.fileDelivery ??
      (readAnswer === null
        ? await this.laneDeliveryEntries(laneContext, llmResponse.provider, llmResponse.model)
        : []);

    return {
      provider: llmResponse.provider,
      model: llmResponse.model,
      content: llmResponse.content,
      latencyMs: llmResponse.latencyMs,
      inputTokens: llmResponse.inputTokens ?? null,
      outputTokens: llmResponse.outputTokens ?? null,
      tokenEstimated: llmResponse.tokenEstimated,
      tokenSource: llmResponse.tokenSource,
      tokenContext: llmResponse.tokenContext ?? TokenLedgerContext.COMPARE,
      status: 'completed',
      errorMessage: null,
      finishReason: llmResponse.finishReason,
      attachmentDelivery,
      ...this.laneExtras(withPictureCard(llmResponse, latestUserPrompt)),
    };
  }

  private async executeSingleModel(
    target: ParallelModelTarget,
    context: AssembledContext,
    threadSettings: ThreadSettings | undefined,
    parallelGroupId: string,
    threadId: string,
    laneHold: PaygHold | undefined,
    read?: LongInputResult,
    onAnswer?: () => void,
    abortSignal?: AbortSignal,
    searchRun?: SurfacePromisedSearchRun,
  ): Promise<ParallelModelResponse> {
    const modelStart = Date.now();
    const { laneId } = this.laneOf(parallelGroupId, target);
    const laneContext = read?.context ?? context;
    const readAnswer = read?.answer ?? null;
    this.logger.debug(`executeSingleModel: streaming lane ${laneId}`);

    if (isStoppedReading(readAnswer)) {
      return this.buildFailedResponse(target.provider, target.model, MEDIA_STOPPED_TEXT);
    }

    try {
      const llmResponse = await this.answerLane(
        target,
        laneContext,
        threadSettings,
        {
          threadId,
          messageId: laneId,
          laneId,
          parallelGroupId,
          ...(abortSignal === undefined ? {} : { abortSignal }),
        },
        laneHold,
        readAnswer,
        onAnswer,
        searchRun,
      );

      return await this.completedLane(llmResponse, laneContext, readAnswer);
    } catch (error: unknown) {
      // Stored as the lane's content ("Error: …") and streamed to the browser,
      // so provider JSON / URLs are replaced here (ADR-125).
      const errorMessage = userFacingErrorText(error, PROVIDER_REQUEST_FAILED_MESSAGE);
      this.logger.warn(
        `executeSingleModel: ${target.provider}/${target.model} failed — ${redactProviderText(error instanceof Error ? error.message : 'unknown')}`,
      );

      const failed = this.buildFailedResponse(
        target.provider,
        target.model,
        errorMessage,
        Date.now() - modelStart,
      );
      // Still emit a delivery summary so the FE knows which files would
      // have reached this lane, resolved against the requested target's own
      // catalog capability.
      failed.attachmentDelivery = await this.laneDeliveryEntries(
        context,
        target.provider,
        target.model,
      );
      return failed;
    }
  }

  // Per-lane capability when the resolver is wired; the provider-level
  // classifier otherwise. Never throws — the capability client degrades to
  // UNKNOWN on its own.
  // Optional parts of a lane result that only some answers carry: the helper calls that ran for
  // it (vision) and the media a media tool made for it. Kept out of executeSingleModel.
  private laneExtras(llmResponse: LlmResponse): Partial<ParallelModelResponse> {
    return {
      ...(llmResponse.helperExecutions === undefined
        ? {}
        : { helperExecutions: llmResponse.helperExecutions }),
      ...responseAttachmentMemory(llmResponse),
      ...(llmResponse.promisedSearch === undefined
        ? {}
        : { promisedSearch: llmResponse.promisedSearch }),
      ...mediaGenerationsField(llmResponse),
      ...(llmResponse.imageMaskRefusal === undefined
        ? {}
        : { imageMaskRefusal: llmResponse.imageMaskRefusal }),
      ...(llmResponse.pluginCalls === undefined ? {} : { pluginCalls: llmResponse.pluginCalls }),
      ...(llmResponse.pluginNotices === undefined
        ? {}
        : { pluginNotices: llmResponse.pluginNotices }),
      ...(llmResponse.vendorToolUnits === undefined
        ? {}
        : { vendorToolUnits: llmResponse.vendorToolUnits }),
      ...(llmResponse.vendorToolSources === undefined
        ? {}
        : { vendorToolSources: llmResponse.vendorToolSources }),
      ...(llmResponse.vendorToolUsage === undefined
        ? {}
        : { vendorToolUsage: llmResponse.vendorToolUsage }),
      ...(llmResponse.vendorToolEvidence === undefined
        ? {}
        : { vendorToolEvidence: llmResponse.vendorToolEvidence }),
    };
  }

  private async laneDeliveryEntries(
    context: AssembledContext,
    provider: string,
    model: string,
  ): Promise<FileDeliveryEntry[]> {
    const entries =
      this.attachmentDelivery === undefined
        ? buildFileDeliveryEntries(context.fileContents, provider, model)
        : await this.attachmentDelivery.entriesFor(context, provider, model);
    return markCarried(entries, context.earlierFileIds);
  }

  private async storeAssistantMessages(
    userId: string,
    threadId: string,
    parallelGroupId: string,
    responses: ParallelModelResponse[],
  ): Promise<void> {
    const storePromises = responses.map((response, laneIndex) => {
      const metadata = this.buildParallelMessageMetadata(response, parallelGroupId);
      return this.chatMessagesRepository.create({
        threadId,
        role: 'ASSISTANT',
        content: linkableAnswer(this.buildParallelMessageContent(response), metadata),
        provider: response.provider,
        model: response.model,
        inputTokens: response.inputTokens ?? undefined,
        outputTokens: response.outputTokens ?? undefined,
        latencyMs: response.latencyMs,
        usedFallback: false,
        metadata: {
          ...metadata,
          // The pick order; the rows are written together, so their timestamps cannot keep it.
          parallelLaneIndex: laneIndex,
        } as InputJsonValue,
      });
    });
    const storedMessages = await Promise.all(storePromises);
    // Dual-write window (2 releases): legacy metadata.fileDelivery is
    // populated above; here we ALSO persist a normalized row per (message,
    // file, provider, model) so the new GET /chat-messages/:id/file-delivery
    // endpoint and downstream consumers can read structured data.
    await this.dualWriteFileDeliveryRecords(userId, threadId, storedMessages, responses);
    this.linkLaneMedia(userId, storedMessages, responses);
  }

  /** Tells the media service which lane message shows each image, video or audio a lane made. */
  private linkLaneMedia(
    userId: string,
    storedMessages: { id: string }[],
    responses: ParallelModelResponse[],
  ): void {
    for (const [index, response] of responses.entries()) {
      const message = storedMessages.at(index);
      if (message === undefined) continue;
      for (const ref of response.mediaGenerations ?? []) {
        void linkMedia(ref.kind, ref.id, userId, message.id);
      }
    }
  }

  private async dualWriteFileDeliveryRecords(
    userId: string,
    threadId: string,
    storedMessages: { id: string }[],
    responses: ParallelModelResponse[],
  ): Promise<void> {
    const records: FileDeliveryRecordInput[] = [];
    for (const [index, response] of responses.entries()) {
      const message = storedMessages.at(index);
      if (!message) {
        continue;
      }
      const entries = response.attachmentDelivery ?? [];
      for (const entry of entries) {
        records.push(this.buildDeliveryRecordInput(message.id, threadId, userId, entry));
      }
    }
    if (records.length === 0) {
      return;
    }
    try {
      await this.fileDeliveryRecordService.recordDeliveries(records);
    } catch (error) {
      this.logger.warn(
        `dualWriteFileDeliveryRecords: failed — ${(error as Error).message}; metadata.fileDelivery still populated`,
      );
    }
  }

  private buildDeliveryRecordInput(
    messageId: string,
    threadId: string,
    userId: string,
    entry: FileDeliveryEntry,
  ): FileDeliveryRecordInput {
    return {
      messageId,
      threadId,
      userId,
      fileId: entry.fileId,
      filename: entry.filename,
      mimeType: entry.mimeType,
      provider: entry.provider,
      model: entry.model,
      mode: entry.mode,
      supportsVision: this.resolveSupportsVisionForRecord(entry),
    };
  }

  private resolveSupportsVisionForRecord(entry: FileDeliveryEntry): boolean {
    if (entry.mode === FileDeliveryMode.NATIVE_IMAGE) {
      return true;
    }
    if (entry.mode === FileDeliveryMode.OMITTED_NO_VISION) {
      return false;
    }
    const provider = entry.provider;
    return (
      VISION_CAPABLE_PROVIDERS.has(provider) || VISION_CAPABLE_PROVIDERS.has(provider.toUpperCase())
    );
  }

  private buildParallelMessageContent(response: ParallelModelResponse): string {
    // A timed-out lane that kept a card says so in its own words, not as an error.
    return response.status === 'completed' || response.mediaGenerations !== undefined
      ? response.content
      : `Error: ${response.errorMessage ?? 'Unknown error'}`;
  }

  private buildParallelMessageMetadata(
    response: ParallelModelResponse,
    parallelGroupId: string,
  ): Record<string, unknown> {
    return {
      parallelExecution: true,
      parallelGroupId,
      status: response.status,
      // Feature 2 — persist token usage transparency on each compare message.
      ...(response.tokenEstimated === undefined ? {} : { tokenEstimated: response.tokenEstimated }),
      ...(response.tokenSource === undefined ? {} : { tokenSource: response.tokenSource }),
      tokenContext: response.tokenContext ?? TokenLedgerContext.COMPARE,
      judgeEnabled: response.judgeEnabled === true,
      judgeModel: response.judgeModel ?? null,
      judgeDisplayName: response.judgeDisplayName ?? response.judgeModel ?? null,
      judgeState: response.judgeState ?? CompareJudgeState.NONE,
      judgeErrorState: response.judgeErrorState ?? null,
      judgeDialogAvailable: response.judgeDialogAvailable === true,
      ...(response.judgeReview ? { judgeReview: response.judgeReview } : {}),
      ...this.buildCompareJudgeMetaPart(response),
      ...this.buildJudgeTokenMetaPart(response),
      // One shared enricher run feeds every lane, so each lane stores the same sources and [n] list.
      ...surfaceResearchMetaPart(response.researchTranscript),
      ...buildStoppedMetaPart(response),
      ...buildMediaMetaPart(response),
      // A refused media request: the lane shows the translated notice, as normal chat does.
      ...imageMaskRefusalMetaPart(response.imageMaskRefusal),
      // What this lane's tools did, as normal chat stores it: the NEXT turn reads it and starts tainted (N1).
      ...buildPluginMetaPart(response),
      // What the provider's own search and code tools did for this lane, and the outside-text flag that comes with it.
      ...buildVendorToolsMetaPart(response),
      // Slice A — per-lane attachment delivery telemetry. Mirrored to the FE
      // via ParallelModelResponse.attachmentDelivery so it can render which
      // files reached which lane, and consumed by the judge prompt builder.
      ...buildFileDeliveryMetaPart({ fileDelivery: response.attachmentDelivery }),
      ...(response.helperExecutions && response.helperExecutions.length > 0
        ? { helperExecutions: response.helperExecutions }
        : {}),
      ...this.buildLaneFindingsMetaPart(response),
      routeRoadmap: this.buildParallelRouteRoadmap(response),
      progressSummary: this.buildParallelProgressSummary(response),
    };
  }

  private buildLaneFindingsMetaPart(response: ParallelModelResponse): Record<string, unknown> {
    return {
      ...responseAttachmentMemory(response),
      // Not `searchContinuation`: that key marks a stored promise that later prompts leave out.
      ...(response.promisedSearch === undefined ? {} : { promisedSearch: response.promisedSearch }),
    };
  }

  // ADR-116 — the ONE comparative verdict, identical on every lane of the run,
  // plus this lane's index so a client can find itself in it. Extracted so
  // buildParallelMessageMetadata stays under the complexity 15 cap.
  private buildCompareJudgeMetaPart(response: ParallelModelResponse): Record<string, unknown> {
    return {
      ...(response.compareLaneIndex === undefined
        ? {}
        : { compareLaneIndex: response.compareLaneIndex }),
      ...(response.compareJudge === undefined ? {} : { compareJudge: response.compareJudge }),
    };
  }

  // Feature 1/2 — judge/critic token usage transparency. Extracted so
  // buildParallelMessageMetadata stays under the complexity 15 cap.
  private buildJudgeTokenMetaPart(response: ParallelModelResponse): Record<string, unknown> {
    return {
      ...(response.judgeInputTokens === undefined
        ? {}
        : { judgeInputTokens: response.judgeInputTokens }),
      ...(response.judgeOutputTokens === undefined
        ? {}
        : { judgeOutputTokens: response.judgeOutputTokens }),
      ...(response.judgeTokenEstimated === undefined
        ? {}
        : { judgeTokenEstimated: response.judgeTokenEstimated }),
      ...(response.judgeTokenSource === undefined
        ? {}
        : { judgeTokenSource: response.judgeTokenSource }),
    };
  }

  private buildParallelRouteRoadmap(response: ParallelModelResponse): Record<string, unknown> {
    return {
      routingMode: 'MANUAL_MODEL',
      routerModel: null,
      selectedProvider: response.provider,
      selectedModel: response.model,
      finalProvider: response.provider,
      finalModel: response.model,
      finalDisplayName: response.model,
      steps: [
        {
          stage: 'tool',
          provider: 'parallel',
          model: 'parallel',
          displayName: 'Parallel compare',
          description: `Model finished with status ${response.status}`,
        },
        {
          stage: 'execution',
          provider: response.provider,
          model: response.model,
          displayName: response.model,
        },
      ],
    };
  }

  private buildParallelProgressSummary(
    response: ParallelModelResponse,
  ): Array<Record<string, unknown>> {
    const completed = response.status === 'completed';
    return [
      {
        label: 'Request accepted',
        description: 'Parallel comparison was queued.',
        actorType: 'request',
        actorName: 'Claw',
        status: 'completed',
      },
      {
        label: 'Launching comparison',
        description: 'The model finished its parallel run.',
        actorType: 'system',
        actorName: 'Parallel compare',
        status: completed ? 'completed' : 'error',
      },
      {
        label: completed ? 'Response complete' : 'Response failed',
        description: completed
          ? 'Parallel response saved to the thread.'
          : (response.errorMessage ?? 'Parallel execution failed'),
        actorType: 'model',
        actorName: `${response.provider} / ${response.model}`,
        status: completed ? 'completed' : 'error',
      },
    ];
  }

  private buildTimedOutResponse(provider: string, model: string): ParallelModelResponse {
    return {
      provider,
      model,
      content: '',
      latencyMs: this.timeoutMs,
      inputTokens: null,
      outputTokens: null,
      status: 'timeout',
      errorMessage: `Model execution timed out after ${String(this.timeoutMs)}ms`,
    };
  }

  private buildFailedResponse(
    provider: string,
    model: string,
    errorMessage: string,
    latencyMs?: number,
  ): ParallelModelResponse {
    return {
      provider,
      model,
      content: '',
      latencyMs: latencyMs ?? 0,
      inputTokens: null,
      outputTokens: null,
      status: 'failed',
      errorMessage,
    };
  }
}
