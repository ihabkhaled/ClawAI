import { latestUserTurnText } from '../utilities/quoted-turn.utility';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { PaygSurface, TokenLedgerContext, TokenUsageSource } from '@claw/shared-types';

import { OLLAMA_PROVIDER } from '../../../common/constants';
import { BusinessException } from '../../../common/errors';
import {
  CRITIC_MODEL_LOCAL_ONLY_SUMMARY,
  JUDGE_MODEL_LOCAL_ONLY_SUMMARY,
  LOCAL_ONLY_BLOCKED_CODE,
  LOCAL_ONLY_BLOCKED_MESSAGE,
} from '../constants/local-only.constants';
import { isLocalOnlyRefusal, isOnPremiseModel } from '../utilities/local-only-turn.utility';
import { firstToLastBraceSpan } from '../../../common/utilities/brace-span.utility';
import { firstFencedBlock } from '../../../common/utilities/first-fenced-block.utility';
import {
  PAYG_WORKFLOW_CRITIC,
  PAYG_WORKFLOW_JUDGE,
  PAYG_WORKFLOW_JUDGE_REVISION,
} from '../constants/payg.constants';
import { AiStreamStage, JudgeDecision } from '../../../common/enums';
import { OrchestrationStageStatus } from '../../../common/enums/orchestration-stage-status.enum';
import {
  buildAttachedFilesManifest,
  buildCriticSystemPrompt,
  buildCriticUserPrompt,
  buildFileDeliveryEntries,
  buildLaneDeliverySummary,
  parseJudgeModel,
} from '../../../common/utilities';
import {
  CRITIC_CLOUD_MODELS,
  CRITIC_LOCAL_MODEL,
  CRITIC_MODEL_REFUSED_SUMMARY,
  CRITIC_NO_ALLOWED_MODEL_SUMMARY,
  CRITIC_PARSE_FAILURE_SCORE,
  CRITIC_PARSE_FAILURE_SUMMARY,
  JUDGE_CONFIDENCE_THRESHOLD,
  JUDGE_FILE_GROUNDING_CLAUSE,
  JUDGE_LOCAL_MODEL,
  JUDGE_MODEL_REFUSED_SUMMARY,
  JUDGE_NO_CRITIC_NOTE,
  JUDGE_REFEREE_AUTO_CATEGORIES,
  JUDGE_SYSTEM_PROMPT,
  REVIEW_ORIGINAL_INSTRUCTIONS_FRAME,
} from '../constants/judge-referee.constants';
import { AccessControlService } from '../services/access-control.service';
import { FileDeliveryRecordService } from '../services/file-delivery-record.service';
import { LocalModelSelectionService } from '../services/local-model-selection.service';
import type { AssembledContext } from '../types/context.types';
import type { LlmResponse, MessageRoutedData, ThreadSettings } from '../types/execution.types';
import type { FileDeliveryRecordView } from '../types/file-delivery-record.types';
import type { FileDeliveryEntry } from '../types/file-delivery.types';
import { FileDeliveryMode } from '../../../common/enums/file-delivery-mode.enum';
import type {
  CriticEvaluation,
  JudgeRefereeConfig,
  JudgeRefereeMetadata,
  JudgeRefereeResult,
  JudgeResponseType,
  JudgeReviewPayload,
  JudgeTokenUsage,
  JudgeVerdict,
  ParsedJudgeVerdict,
  ReviewModelTarget,
} from '../types/judge-referee.types';
import type { ParsedJudgeModel } from '../../../common/types';
import { ChatExecutionManager } from './chat-execution.manager';
import { ChatStreamService } from '../services/chat-stream.service';
import { resolveContextTurnText } from '../utilities/attachment-only-turn.utility';
import { isReviewModelRefusal } from '../utilities/review-model-refusal.utility';

@Injectable()
export class JudgeRefereeManager {
  private readonly logger = new Logger(JudgeRefereeManager.name);

  constructor(
    private readonly chatStreamService: ChatStreamService,
    private readonly localModelSelection?: LocalModelSelectionService,
    // Optional so legacy tests that construct the manager with two args keep
    // compiling; supplied by the Nest DI container in production where the
    // plan-feature defense-in-depth gate must fire before any critic LLM call.
    private readonly accessControlService?: AccessControlService,
    // Slice D — optional source-of-truth for per-(message, file, model)
    // delivery mode. When supplied, judge/critic prompts prefer the durable
    // file_delivery_records table over the inline metadata.fileDelivery JSON
    // path. Optional so legacy tests that construct the manager without it
    // keep compiling and fall back to the context.fileContents heuristic.
    private readonly fileDeliveryRecordService?: FileDeliveryRecordService,
  ) {}

  private executionManager: ChatExecutionManager | null = null;

  setExecutionManager(manager: ChatExecutionManager): void {
    this.executionManager = manager;
  }

  shouldActivate(config: JudgeRefereeConfig): boolean {
    if (config.enabled) {
      return true;
    }
    if (config.category && JUDGE_REFEREE_AUTO_CATEGORIES.has(config.category)) {
      return true;
    }
    return false;
  }

  async evaluate(
    response: LlmResponse,
    context: AssembledContext,
    config: JudgeRefereeConfig,
    payload: MessageRoutedData,
    threadSettings?: ThreadSettings,
  ): Promise<JudgeRefereeResult> {
    const startTime = Date.now();
    this.logger.log(
      `evaluate: starting judge-referee for ${payload.messageId} category=${config.category ?? 'none'}`,
    );

    // Resolve a critic ONLY when one was actually requested. Resolving
    // unconditionally meant a disabled critic still auto-picked a cloud model
    // from CRITIC_CLOUD_MODELS and reported it, so the judge panel displayed
    // "ANTHROPIC/claude-sonnet-4" as the critic for a critic that never ran.
    const criticEnabled = config.criticEnabled === true;
    const criticTarget = criticEnabled
      ? await this.resolveCriticTarget(response.provider, config, context.userId)
      : null;
    // No named model means the platform picked the critic (`selectCriticModel`).
    const pickedByUser = (config.criticModel ?? '').trim().length > 0;
    const criticModelInfo = criticTarget === null ? null : { ...criticTarget, pickedByUser };
    const criticModelLabel =
      criticModelInfo === null ? null : `${criticModelInfo.provider}/${criticModelInfo.model}`;
    const overrideJudgeModel = threadSettings?.judgeModel ?? null;
    // Feature 1 — a user-chosen cloud connector model now runs through the
    // normal provider path. AUTO / unset keeps the local-first default.
    const judgeTarget = {
      ...(await this.resolveJudgeTarget(overrideJudgeModel ?? JUDGE_LOCAL_MODEL)),
      pickedByUser: overrideJudgeModel !== null,
    };
    const judgeModelLabel = `${judgeTarget.provider}/${judgeTarget.model}`;
    this.chatStreamService.emitJudgeEvaluating(payload.threadId, criticModelLabel, judgeModelLabel);

    // Slice D — prefer file_delivery_records (durable, per-(message,file,model)
    // truth) over the inline metadata.fileDelivery JSON path. Falls back to
    // context.fileContents when the table is empty (legacy / pre-Slice-D
    // messages) or the service is unavailable (tests).
    const deliveryRecords = await this.loadDeliveryRecords(payload.messageId, context.userId);

    // Execution order is generator -> critic -> judge: the critic's score and
    // feedback are an input to callJudge below, so the judge always rules on a
    // draft the critic has already been given a chance to improve. Each step
    // gets its own active/completed pair on the orchestration timeline so the
    // UI shows which of the two is running, not one merged "verifying" blob —
    // and nothing is emitted for the critic step when it is disabled.
    const criticEvaluation =
      criticEnabled && criticModelInfo === null
        ? this.buildUnavailableCriticEvaluation(config)
        : await this.runCriticEvaluation(
            criticModelInfo,
            response,
            context,
            config,
            payload.threadId,
            deliveryRecords,
          );

    this.emitReviewStage(
      payload.threadId,
      AiStreamStage.JUDGING,
      judgeModelLabel,
      OrchestrationStageStatus.ACTIVE,
    );
    const judgeVerdict = await this.callJudge(
      response,
      criticEvaluation,
      context,
      config,
      judgeTarget,
      deliveryRecords,
    );
    this.emitReviewStage(
      payload.threadId,
      AiStreamStage.JUDGING,
      judgeModelLabel,
      OrchestrationStageStatus.COMPLETED,
    );

    const totalLatencyMs = Date.now() - startTime;
    this.logger.log(
      `evaluate: verdict=${judgeVerdict.decision} confidence=${String(judgeVerdict.confidence.toFixed(2))} totalLatencyMs=${String(totalLatencyMs)}`,
    );

    const result: JudgeRefereeResult = {
      originalResponse: response,
      criticEvaluation,
      judgeVerdict,
      totalLatencyMs,
      tokenUsage: this.buildJudgeTokenUsage(criticEvaluation, judgeVerdict),
    };
    return this.completeEvaluation(
      result,
      response,
      criticEvaluation,
      context,
      payload,
      threadSettings,
      judgeTarget,
    );
  }

  private async completeEvaluation(
    result: JudgeRefereeResult,
    response: LlmResponse,
    criticEvaluation: CriticEvaluation,
    context: AssembledContext,
    payload: MessageRoutedData,
    threadSettings: ThreadSettings | undefined,
    judgeTarget: ReviewModelTarget,
  ): Promise<JudgeRefereeResult> {
    if (result.judgeVerdict.decision === JudgeDecision.REVISE && this.executionManager) {
      result.revisedResponse = await this.attemptRevision(
        response,
        criticEvaluation,
        context,
        payload,
        threadSettings,
      );
    }

    if (
      result.judgeVerdict.decision === JudgeDecision.ESCALATE &&
      result.judgeVerdict.response.trim().length > 0
    ) {
      result.escalatedResponse = {
        content: result.judgeVerdict.response,
        provider: judgeTarget.provider,
        model: judgeTarget.model,
        latencyMs: result.judgeVerdict.latencyMs,
        usedFallback: false,
      };
    }

    return result;
  }

  private async runCriticEvaluation(
    criticModelInfo: ReviewModelTarget | null,
    response: LlmResponse,
    context: AssembledContext,
    config: JudgeRefereeConfig,
    threadId: string,
    deliveryRecords: FileDeliveryRecordView[] | undefined,
  ): Promise<CriticEvaluation> {
    if (criticModelInfo === null) {
      return this.buildSkippedCriticEvaluation(config);
    }

    const modelLabel = `${criticModelInfo.provider}/${criticModelInfo.model}`;
    this.emitReviewStage(
      threadId,
      AiStreamStage.CRITIQUING,
      modelLabel,
      OrchestrationStageStatus.ACTIVE,
    );
    const evaluation = await this.callCriticWithModel(
      response,
      context,
      config,
      criticModelInfo,
      deliveryRecords,
    );
    this.emitReviewStage(
      threadId,
      AiStreamStage.CRITIQUING,
      modelLabel,
      OrchestrationStageStatus.COMPLETED,
    );
    return evaluation;
  }

  buildMetadata(result: JudgeRefereeResult): JudgeRefereeMetadata {
    const judgeReview = this.buildJudgeReviewPayload(result);

    return {
      judgeEnabled: true,
      criticModel: result.criticEvaluation.model,
      criticFeedback: result.criticEvaluation.feedback,
      criticScore: result.criticEvaluation.score,
      criticSummary: result.criticEvaluation.summary,
      criticRequested: result.criticEvaluation.requested,
      criticParseFailed: result.criticEvaluation.parseFailed === true,
      judgeModel: result.judgeVerdict.model,
      judgeDecision: result.judgeVerdict.decision,
      judgeReasoning: result.judgeVerdict.reasoning,
      judgeConfidence: result.judgeVerdict.confidence,
      revisionsCount: result.revisedResponse ? 1 : 0,
      judgeTotalLatencyMs: result.totalLatencyMs,
      judgeErrorState: result.judgeVerdict.fallbackState ?? null,
      judgeReview,
      // Feature 2 — judge/critic combined token usage transparency.
      ...(result.tokenUsage === undefined
        ? {}
        : {
            judgeInputTokens: result.tokenUsage.inputTokens,
            judgeOutputTokens: result.tokenUsage.outputTokens,
            judgeTokenEstimated: result.tokenUsage.estimated,
            judgeTokenSource: result.tokenUsage.source,
          }),
    };
  }

  /**
   * The single-lane critic on its own, for Compare.
   *
   * Compare no longer runs `evaluate` per lane — its judge is one comparative
   * call (ADR-116) — but a user who switched the critic on still gets a critic
   * pass per answer, whose notes the comparative judge reads. Same target
   * resolution, same plan gate, same parse-failure marker as `evaluate`.
   */
  async critiqueLane(
    response: LlmResponse,
    context: AssembledContext,
    config: JudgeRefereeConfig,
  ): Promise<CriticEvaluation> {
    const target = await this.resolveCriticTarget(response.provider, config, context.userId);
    return target === null
      ? this.buildUnavailableCriticEvaluation(config)
      : this.callCriticWithModel(response, context, config, target);
  }

  private async callCriticWithModel(
    response: LlmResponse,
    context: AssembledContext,
    config: JudgeRefereeConfig,
    criticModel: ReviewModelTarget,
    deliveryRecords?: FileDeliveryRecordView[],
  ): Promise<CriticEvaluation> {
    const startTime = Date.now();
    const criticPrompt = buildCriticSystemPrompt(config.category);

    this.logger.debug(
      `callCritic: using ${criticModel.provider}/${criticModel.model} for category=${config.category ?? 'generic'}`,
    );

    const userPrompt = this.extractUserPrompt(context);
    const attachments = this.buildAttachmentsBlock(context, response, deliveryRecords);
    const criticContext = this.buildReviewContext(
      context,
      criticPrompt,
      buildCriticUserPrompt(userPrompt, response.content, attachments),
    );

    try {
      if (!this.executionManager) {
        throw new Error('ExecutionManager not set');
      }
      // Defense-in-depth — re-assert the plan-feature gate right before the
      // critic LLM is invoked. The service-boundary check
      // (assertCompareAccess) already ran for the user-facing request; this
      // catches any future code path that bypasses the boundary. Skipped if
      // no userId was supplied (legacy tests / callers).
      if (config.userId !== undefined && this.accessControlService) {
        await this.accessControlService.assertCanUseCritic(config.userId);
      }
      await this.assertReviewModelAllowed(context.userId, criticModel, config);
      const criticResponse = await this.executionManager.callProvider(
        criticModel.provider,
        criticModel.model,
        criticContext,
        startTime,
        false,
        undefined,
        undefined,
        undefined,
        TokenLedgerContext.JUDGE,
        { surface: PaygSurface.JUDGE, workflow: PAYG_WORKFLOW_CRITIC },
      );

      const parsed = this.parseCriticOutput(criticResponse.content);
      const latencyMs = Date.now() - startTime;

      return {
        feedback: parsed.feedback,
        score: parsed.score,
        summary: parsed.summary,
        requested: true,
        parseFailed: parsed.parseFailed,
        category: config.category ?? 'generic',
        model: `${criticModel.provider}/${criticModel.model}`,
        latencyMs,
        inputTokens: criticResponse.inputTokens,
        outputTokens: criticResponse.outputTokens,
        tokenEstimated: criticResponse.tokenEstimated,
        tokenSource: criticResponse.tokenSource,
      };
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      this.logger.warn(`callCritic: failed — ${msg}. Persisting parse-failure marker.`);
      return {
        feedback: [],
        score: CRITIC_PARSE_FAILURE_SCORE,
        summary: this.criticFailureSummary(error),
        requested: true,
        parseFailed: true,
        category: config.category ?? 'generic',
        model: `${criticModel.provider}/${criticModel.model}`,
        latencyMs: Date.now() - startTime,
      };
    }
  }

  /**
   * On a local-only turn a reviewer runs on the operator's own runtime or not at all, whoever picked it. A
   * reviewer the USER picked also passes the plan and price check any picked model passes; one the platform picked
   * (the local default judge, the automatic critic) never fails that check. Called inside the reviewer's own try,
   * so a refusal skips that review and keeps the answer.
   */
  private async assertReviewModelAllowed(
    userId: string,
    target: ReviewModelTarget,
    config: JudgeRefereeConfig,
  ): Promise<void> {
    if (config.isLocalOnly && !isOnPremiseModel(target.provider, target.model)) {
      throw new BusinessException(
        LOCAL_ONLY_BLOCKED_MESSAGE,
        LOCAL_ONLY_BLOCKED_CODE,
        HttpStatus.CONFLICT,
      );
    }
    if (target.pickedByUser === true) {
      await this.accessControlService?.assertCanUsePickedReviewModel(userId, target);
    }
  }

  private criticFailureSummary(error: unknown): string {
    if (isLocalOnlyRefusal(error)) {
      return CRITIC_MODEL_LOCAL_ONLY_SUMMARY;
    }
    return isReviewModelRefusal(error)
      ? CRITIC_MODEL_REFUSED_SUMMARY
      : CRITIC_PARSE_FAILURE_SUMMARY;
  }

  /** Why the judge was refused, or null when it failed for another reason. */
  private judgeRefusalSummary(error: unknown): string | null {
    if (isLocalOnlyRefusal(error)) {
      return JUDGE_MODEL_LOCAL_ONLY_SUMMARY;
    }
    return isReviewModelRefusal(error) ? JUDGE_MODEL_REFUSED_SUMMARY : null;
  }

  // Used when the user did not opt into the critic for this run. We still
  // record a CriticEvaluation row so the JudgeReview payload has a stable
  // shape and the UI can render "Critic was not requested." instead of
  // pretending the critic produced an empty review.
  // No critic ran, so no critic model is reported. Naming a model here made the
  // UI attribute a review to a model that was never called.
  private buildSkippedCriticEvaluation(config: JudgeRefereeConfig): CriticEvaluation {
    return {
      feedback: [],
      score: 1.0,
      summary: '',
      requested: false,
      parseFailed: false,
      category: config.category ?? 'generic',
      model: '',
      latencyMs: 0,
    };
  }

  /** The critic was asked for but no automatic model is the user's to use: said plainly, never faked. */
  private buildUnavailableCriticEvaluation(config: JudgeRefereeConfig): CriticEvaluation {
    return {
      feedback: [],
      score: CRITIC_PARSE_FAILURE_SCORE,
      summary: CRITIC_NO_ALLOWED_MODEL_SUMMARY,
      requested: true,
      parseFailed: true,
      category: config.category ?? 'generic',
      model: '',
      latencyMs: 0,
    };
  }

  // Puts the critic and judge steps on the orchestration timeline as their own
  // active -> completed entries (reusing the same channel every other manager
  // in this module uses for step-by-step visibility), so the UI can show
  // "Critiquing" and "Judging" as distinct, sequential steps instead of one
  // merged "Verifying answer" span with no indication of which model is
  // running or how long each half took.
  private emitReviewStage(
    threadId: string,
    stage: typeof AiStreamStage.CRITIQUING | typeof AiStreamStage.JUDGING,
    modelLabel: string,
    status: OrchestrationStageStatus,
  ): void {
    const isCritic = stage === AiStreamStage.CRITIQUING;
    this.chatStreamService.emitOrchestrationStage(threadId, {
      label: isCritic ? 'Critiquing the draft' : 'Judging the response',
      status,
      detail: modelLabel,
      stageId: `${stage}:${modelLabel}`,
    });
  }

  private async callJudge(
    response: LlmResponse,
    criticEval: CriticEvaluation,
    context: AssembledContext,
    config: JudgeRefereeConfig,
    judgeTarget: ReviewModelTarget,
    deliveryRecords?: FileDeliveryRecordView[],
  ): Promise<JudgeVerdict> {
    const startTime = Date.now();
    const judgeLabel = `${judgeTarget.provider}/${judgeTarget.model}`;

    this.logger.debug(`callJudge: using ${judgeLabel}`);

    const judgeContext = this.buildJudgeContext(response, criticEval, context, deliveryRecords);

    try {
      if (!this.executionManager) {
        throw new Error('ExecutionManager not set');
      }
      await this.assertReviewModelAllowed(context.userId, judgeTarget, config);
      // Feature 1 — execute the judge (cloud or local) through the SAME
      // provider path as chat so its token usage is captured + estimated, and
      // tag it with the JUDGE context.
      const judgeResponse = await this.executionManager.callProvider(
        judgeTarget.provider,
        judgeTarget.model,
        judgeContext,
        startTime,
        false,
        undefined,
        undefined,
        undefined,
        TokenLedgerContext.JUDGE,
        { surface: PaygSurface.JUDGE, workflow: PAYG_WORKFLOW_JUDGE },
      );

      const verdict = this.parseJudgeOutput(judgeResponse.content);
      return {
        ...verdict,
        model: judgeLabel,
        latencyMs: Date.now() - startTime,
        inputTokens: judgeResponse.inputTokens,
        outputTokens: judgeResponse.outputTokens,
        tokenEstimated: judgeResponse.tokenEstimated,
        tokenSource: judgeResponse.tokenSource,
      };
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      this.logger.warn(`callJudge: failed — ${msg}. Marking the judge unavailable.`);
      const refusal = this.judgeRefusalSummary(error);
      return {
        decision: JudgeDecision.UNAVAILABLE,
        summary: refusal ?? 'The judge could not complete a review.',
        reasoning: refusal ?? 'The judge service was unavailable.',
        confidence: 0,
        response: '',
        responseType: 'unavailable',
        recommendedChanges: [],
        model: judgeLabel,
        latencyMs: Date.now() - startTime,
        wasFallback: true,
        fallbackState: 'unavailable',
      };
    }
  }

  private buildJudgeContext(
    response: LlmResponse,
    criticEval: CriticEvaluation,
    context: AssembledContext,
    deliveryRecords?: FileDeliveryRecordView[],
  ): AssembledContext {
    const userPrompt = this.extractUserPrompt(context);
    const attachments = this.buildAttachmentsBlock(context, response, deliveryRecords);
    const sections: string[] = [];
    if (attachments !== undefined) {
      if (attachments.manifestBlock.length > 0) {
        sections.push(attachments.manifestBlock);
      }
      if (attachments.perLaneDelivery.length > 0) {
        sections.push(`Delivery summary:\n${attachments.perLaneDelivery}`);
      }
    }
    sections.push(`User question: ${userPrompt}`);
    sections.push(`\nAI response:\n${response.content}`);
    if (!criticEval.requested) {
      // The placeholder row of a run without a critic (score 1, no feedback) reads
      // as "a critic found nothing", and the judge then quoted a critic nobody asked for.
      sections.push(`\n${JUDGE_NO_CRITIC_NOTE}`);
    } else if (criticEval.parseFailed === true) {
      // Showing the placeholder score here would present an absence of
      // judgement as an opinion. The judge still has the answer and the whole
      // conversation, so it can decide on the merits.
      sections.push(`\nCritic evaluation: unavailable — it could not be parsed.`);
    } else {
      sections.push(`\nCritic evaluation:`);
      sections.push(`Score: ${String(criticEval.score)}`);
      sections.push(
        `Feedback: ${criticEval.feedback.length > 0 ? criticEval.feedback.join('; ') : 'No issues found'}`,
      );
    }

    // Records (durable) win over context.fileContents (legacy) when present.
    const hasFiles =
      (deliveryRecords !== undefined && deliveryRecords.length > 0) ||
      (context.fileContents ?? []).length > 0;
    const systemPrompt = hasFiles
      ? `${JUDGE_SYSTEM_PROMPT}${JUDGE_FILE_GROUNDING_CLAUSE}`
      : JUDGE_SYSTEM_PROMPT;

    return this.buildReviewContext(context, systemPrompt, sections.join('\n'));
  }

  /**
   * The context a reviewer needs: the whole conversation, plus its own brief.
   *
   * Both the critic and the judge used to do
   * `{ ...context, systemPrompt: reviewPrompt, threadMessages: [oneSynthetic] }`
   * — deleting the conversation and replacing the user's own system prompt.
   * Two things followed, neither intended:
   *
   *  - The judge's prompt promises it "the original user question", and it
   *    received only the LAST user turn. Where the question was asked three
   *    turns ago and refined since, it judged an answer against a fragment.
   *  - Memories, cross-thread material and research evidence survived the
   *    spread and were still rendered into the system message, so a reviewer
   *    silently received context it was never told it had, while the
   *    conversation it was explicitly promised had been removed.
   *
   * Now the conversation stays, the review question is APPENDED as a turn, and
   * the assistant's own instructions are shown as DATA. A reviewer must know
   * what the user asked the assistant to be in order to judge compliance, but
   * must not obey it: unframed, a thread whose system prompt says "answer only
   * in French" produces a judge verdict in French.
   */
  private buildReviewContext(
    context: AssembledContext,
    reviewSystemPrompt: string,
    reviewQuestion: string,
  ): AssembledContext {
    const original = context.systemPrompt?.trim() ?? '';
    const systemPrompt =
      original.length > 0
        ? [REVIEW_ORIGINAL_INSTRUCTIONS_FRAME, original, '---', reviewSystemPrompt].join('\n\n')
        : reviewSystemPrompt;

    const question = {
      role: 'USER',
      content: reviewQuestion,
    } as AssembledContext['threadMessages'][0];

    // A reviewer never asks the user anything: it must answer in its own format.
    return {
      ...context,
      systemPrompt,
      questionsOffered: undefined,
      threadMessages: [...context.threadMessages, question],
    };
  }

  // Builds the attachments block consumed by the judge + critic prompts.
  // Returns undefined when there are no files (so callers can short-circuit
  // back to the legacy prompt shape).
  //
  // Slice D — when `deliveryRecords` is supplied AND non-empty, the per-lane
  // delivery summary is built from the durable file_delivery_records table
  // (source of truth) instead of re-classifying context.fileContents via the
  // provider-vision heuristic. The manifest block still uses
  // context.fileContents because the records table does not store snippet
  // content. When records are absent we fall back to the legacy heuristic
  // path so pre-Slice-D messages keep their existing prompt shape.
  //
  // ADR-120: between the durable records and the heuristic sits the
  // generator's own `response.fileDelivery` — the per-lane decision its
  // payload was actually built from, resolved against that model's real
  // catalog capability. The provider-level heuristic is now only the last
  // resort for a response that carries no record at all.
  private buildAttachmentsBlock(
    context: AssembledContext,
    response: LlmResponse,
    deliveryRecords?: FileDeliveryRecordView[],
  ): { manifestBlock: string; perLaneDelivery: string } | undefined {
    const files = context.fileContents ?? [];
    const records = deliveryRecords ?? [];
    if (files.length === 0 && records.length === 0) {
      return undefined;
    }
    const { provider, model } = response;
    const fromRecords =
      records.length > 0 ? this.deliveryEntriesFromRecords(records, provider, model) : [];
    const entries =
      fromRecords.length > 0
        ? fromRecords
        : (response.fileDelivery ?? buildFileDeliveryEntries(files, provider, model));
    return {
      manifestBlock: buildAttachedFilesManifest(files),
      perLaneDelivery: buildLaneDeliverySummary(entries),
    };
  }

  // Slice D — converts persisted FileDeliveryRecord rows for THIS lane
  // (provider+model) into the FileDeliveryEntry shape expected by
  // buildLaneDeliverySummary. Rows for other lanes are filtered out so the
  // lane summary only counts what this specific (provider, model) actually
  // received at execution time.
  private deliveryEntriesFromRecords(
    records: FileDeliveryRecordView[],
    provider: string,
    model: string,
  ): FileDeliveryEntry[] {
    return records
      .filter((row) => row.provider === provider && row.model === model)
      .map((row) => ({
        fileId: row.fileId,
        filename: row.filename,
        mimeType: row.mimeType,
        provider: row.provider,
        model: row.model,
        mode: row.mode as FileDeliveryMode,
      }));
  }

  // Slice D — attempts to load the durable file_delivery_records rows for
  // the original message. Returns undefined (NOT empty) when the lookup
  // fails or the service is not wired so callers can cleanly distinguish
  // "records source-of-truth applies" from "fall back to context.fileContents".
  private async loadDeliveryRecords(
    messageId: string,
    userId: string,
  ): Promise<FileDeliveryRecordView[] | undefined> {
    if (!this.fileDeliveryRecordService) {
      return undefined;
    }
    try {
      const rows = await this.fileDeliveryRecordService.getDeliveriesForMessage(messageId, userId);
      this.logger.debug(
        `loadDeliveryRecords: messageId=${messageId} returned ${String(rows.length)} rows`,
      );
      return rows;
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      this.logger.warn(
        `loadDeliveryRecords: failed for messageId=${messageId} — ${msg}. Falling back to context.fileContents.`,
      );
      return undefined;
    }
  }

  private buildJudgeReviewPayload(result: JudgeRefereeResult): JudgeReviewPayload {
    const revisedAnswer = result.revisedResponse?.content ?? null;
    const escalatedAnswer = result.escalatedResponse?.content ?? null;
    const judgeResponse =
      escalatedAnswer ??
      revisedAnswer ??
      result.judgeVerdict.response ??
      result.judgeVerdict.summary ??
      result.judgeVerdict.reasoning;
    let judgeResponseType = revisedAnswer ? 'revised_answer' : result.judgeVerdict.responseType;
    if (escalatedAnswer) {
      judgeResponseType = 'escalated_answer';
    }

    return {
      version: 1,
      judgeDecision: result.judgeVerdict.decision,
      judgeModel: result.judgeVerdict.model,
      judgeDisplayName: result.judgeVerdict.model,
      judgeConfidence: result.judgeVerdict.confidence,
      judgeReasoning: result.judgeVerdict.reasoning,
      judgeSummary: result.judgeVerdict.summary,
      judgeResponse,
      judgeResponseType,
      criticModel: result.criticEvaluation.model,
      criticDisplayName: result.criticEvaluation.model,
      criticFeedback: result.criticEvaluation.feedback,
      criticScore: result.criticEvaluation.score,
      criticSummary: result.criticEvaluation.summary,
      criticRequested: result.criticEvaluation.requested,
      criticParseFailed: result.criticEvaluation.parseFailed === true,
      originalExecutionModel: `${result.originalResponse.provider}/${result.originalResponse.model}`,
      originalExecutionDisplayName: `${result.originalResponse.provider}/${result.originalResponse.model}`,
      originalAnswerSnapshot: result.originalResponse.content,
      revisedAnswer,
      escalatedAnswer,
      judgeLatencyMs: result.judgeVerdict.latencyMs,
      criticLatencyMs: result.criticEvaluation.latencyMs,
      judgeTotalLatencyMs: result.totalLatencyMs,
      judgeMetadata: {
        category: result.criticEvaluation.category,
        recommendedChanges: result.judgeVerdict.recommendedChanges,
      },
      judgeDialogAvailable: result.judgeVerdict.wasFallback !== true,
      generatedAt: new Date().toISOString(),
    };
  }

  private async attemptRevision(
    originalResponse: LlmResponse,
    criticEval: CriticEvaluation,
    context: AssembledContext,
    _payload: MessageRoutedData,
    threadSettings?: ThreadSettings,
  ): Promise<LlmResponse | undefined> {
    if (!this.executionManager) {
      return undefined;
    }

    this.logger.log('attemptRevision: generating revised response with critic feedback');

    const feedbackText = criticEval.feedback.join('\n- ');
    const revisionInstruction = `The previous response had these issues:\n- ${feedbackText}\n\nPlease regenerate an improved response that addresses all the above feedback.`;

    const revisedContext: AssembledContext = {
      ...context,
      threadMessages: [
        ...context.threadMessages,
        {
          role: 'ASSISTANT',
          content: originalResponse.content,
        } as AssembledContext['threadMessages'][0],
        { role: 'USER', content: revisionInstruction } as AssembledContext['threadMessages'][0],
      ],
    };

    try {
      const revised = await this.executionManager.callProvider(
        originalResponse.provider,
        originalResponse.model,
        revisedContext,
        Date.now(),
        false,
        threadSettings,
        undefined,
        undefined,
        TokenLedgerContext.JUDGE,
        { surface: PaygSurface.JUDGE, workflow: PAYG_WORKFLOW_JUDGE_REVISION },
      );
      this.logger.log(
        `attemptRevision: revision complete — contentLen=${String(revised.content.length)}`,
      );
      // Stopped while revising: the first answer stays. An empty "revision" would replace it.
      return revised.finishReason === 'cancelled' ? undefined : revised;
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      this.logger.warn(`attemptRevision: failed — ${msg}. Returning original.`);
      return undefined;
    }
  }

  // Resolves the critic execution target. When the user explicitly selected a
  // critic model in the compare DTO, that selection wins — parsed the same way
  // judge models are (PROVIDER:model or plain local model name). Otherwise we
  // fall back to the legacy auto-pick: local in local-only mode, else the first
  // cloud critic from CRITIC_CLOUD_MODELS that doesn't match the generator's
  // provider. This is the single fix for the "Critic model is hardcoded to
  // ANTHROPIC/claude-sonnet-4" bug.
  async resolveCriticTarget(
    generatorProvider: string,
    config: JudgeRefereeConfig,
    userId = '',
  ): Promise<{ provider: string; model: string } | null> {
    const userSelected = config.criticEnabled === true ? (config.criticModel ?? '').trim() : '';
    if (userSelected.length > 0) {
      const parsed: ParsedJudgeModel = parseJudgeModel(userSelected);
      if (parsed.provider !== null) {
        const isOllamaLocal = parsed.provider === OLLAMA_PROVIDER;
        return {
          provider: parsed.provider,
          model: isOllamaLocal ? await this.resolveModel(parsed.model) : parsed.model,
        };
      }
      const localModel = parsed.model.length > 0 ? parsed.model : CRITIC_LOCAL_MODEL;
      return { provider: OLLAMA_PROVIDER, model: await this.resolveModel(localModel) };
    }
    return this.selectCriticModel(generatorProvider, config.isLocalOnly, userId);
  }

  /**
   * The automatic critic: the first cloud critic of another provider that the user's plan allows, else the
   * installed local default when the plan allows it, else none. It may charge the user, so it is checked like a
   * pick of theirs (`mayPlatformReviewWith`).
   */
  async selectCriticModel(
    generatorProvider: string,
    isLocalOnly: boolean,
    userId = '',
  ): Promise<{ provider: string; model: string } | null> {
    const cloud = isLocalOnly
      ? []
      : CRITIC_CLOUD_MODELS.filter((entry) => entry.provider !== generatorProvider);
    for (const candidate of cloud) {
      if (await this.mayPlatformUse(userId, candidate)) {
        return candidate;
      }
    }
    const model = await this.resolveModel(CRITIC_LOCAL_MODEL);
    const local = { provider: OLLAMA_PROVIDER, model };
    return model !== 'AUTO' && (await this.mayPlatformUse(userId, local)) ? local : null;
  }

  // Without the access service nothing can be proven allowed, so nothing automatic is used.
  private async mayPlatformUse(
    userId: string,
    target: { provider: string; model: string },
  ): Promise<boolean> {
    return (await this.accessControlService?.mayPlatformReviewWith(userId, target)) === true;
  }

  private async resolveModel(model: string): Promise<string> {
    return model !== 'AUTO' ? model : (this.localModelSelection?.resolveDefaultModel() ?? 'AUTO');
  }

  // Feature 1 — resolves a user-chosen judge/critic selection into a concrete
  // execution target. A `PROVIDER:model` string with a known cloud/connector
  // provider routes through that provider (so tokens are captured + recorded);
  // a plain model name keeps the local-first Ollama behavior. AUTO / empty
  // falls back to the resolved local default model.
  // Public because Compare's comparative judge (CompareJudgeManager) resolves
  // the same user selection the same way; two resolvers would drift.
  async resolveJudgeTarget(rawModel: string): Promise<{ provider: string; model: string }> {
    const parsed: ParsedJudgeModel = parseJudgeModel(rawModel);
    if (parsed.provider !== null) {
      const isOllamaLocal = parsed.provider === OLLAMA_PROVIDER;
      return {
        provider: parsed.provider,
        model: isOllamaLocal ? await this.resolveModel(parsed.model) : parsed.model,
      };
    }
    const localModel = parsed.model.length > 0 ? parsed.model : 'AUTO';
    return { provider: OLLAMA_PROVIDER, model: await this.resolveModel(localModel) };
  }

  // Feature 2 — combines critic + judge token usage into a single JUDGE-context
  // ledger entry. Treats a missing side as 0 and downgrades the source to MIXED
  // when one half was estimated and the other native.
  private buildJudgeTokenUsage(critic: CriticEvaluation, judge: JudgeVerdict): JudgeTokenUsage {
    const criticEstimated = critic.tokenEstimated ?? false;
    const judgeEstimated = judge.tokenEstimated ?? false;
    const criticSource = critic.tokenSource ?? TokenUsageSource.ESTIMATED;
    const judgeSource = judge.tokenSource ?? TokenUsageSource.ESTIMATED;
    const allNative =
      criticSource === TokenUsageSource.NATIVE && judgeSource === TokenUsageSource.NATIVE;
    const allEstimated =
      criticSource === TokenUsageSource.ESTIMATED && judgeSource === TokenUsageSource.ESTIMATED;
    let source = TokenUsageSource.MIXED;
    if (allNative) {
      source = TokenUsageSource.NATIVE;
    } else if (allEstimated) {
      source = TokenUsageSource.ESTIMATED;
    }
    return {
      inputTokens: (critic.inputTokens ?? 0) + (judge.inputTokens ?? 0),
      outputTokens: (critic.outputTokens ?? 0) + (judge.outputTokens ?? 0),
      estimated: criticEstimated || judgeEstimated,
      source,
    };
  }

  private parseJudgePlainTextOutput(content: string): ParsedJudgeVerdict | null {
    const normalizedContent = content.trim();
    if (normalizedContent.length === 0) {
      return null;
    }

    const decision = this.inferJudgeDecision(normalizedContent);
    if (decision === null) return null;
    const summary = this.buildJudgeSummary(normalizedContent);
    let responseType: JudgeResponseType = 'verification_note';
    if (decision === JudgeDecision.REVISE) {
      responseType = 'summary';
    } else if (decision === JudgeDecision.ESCALATE) {
      responseType = 'escalated_answer';
    }

    return {
      decision,
      summary,
      reasoning: normalizedContent,
      confidence: JUDGE_CONFIDENCE_THRESHOLD,
      response: normalizedContent,
      responseType,
      recommendedChanges: [],
    };
  }

  private inferJudgeDecision(content: string): JudgeDecision | null {
    const normalized = content.toLowerCase();

    const escalateHints = [
      'escalate',
      'stronger answer',
      'replace the answer',
      'fundamentally flawed',
      'dangerous advice',
      'needs a stronger',
    ];
    if (escalateHints.some((hint) => normalized.includes(hint))) {
      return JudgeDecision.ESCALATE;
    }

    const reviseHints = [
      'revise',
      'needs revision',
      'needs work',
      'fix',
      'improve',
      'missing',
      'incomplete',
    ];
    if (reviseHints.some((hint) => normalized.includes(hint))) return JudgeDecision.REVISE;
    const acceptHints = [
      'accept',
      'approved',
      'passes review',
      'passed review',
      'looks good',
      'no issues',
    ];
    return acceptHints.some((hint) => normalized.includes(hint)) ? JudgeDecision.ACCEPT : null;
  }

  private buildJudgeSummary(content: string): string {
    const normalized = content.replaceAll(/\s+/g, ' ').trim();
    const firstSentence = normalized.split(/(?<=[.!?])\s+/u)[0]?.trim();

    return firstSentence && firstSentence.length > 0
      ? firstSentence.slice(0, 180)
      : normalized.slice(0, 180);
  }

  parseJudgeOutput(content: string): ParsedJudgeVerdict {
    try {
      const parsed = this.extractJudgeJsonOrThrow(content);
      const decision = parsed['decision'];
      this.assertValidDecision(decision);
      return this.buildParsedVerdict(parsed, decision as JudgeDecision);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Parse error';
      this.logger.warn(
        `parseJudgeOutput: failed to parse — ${msg}. Marking the judge unavailable.`,
      );
      const plainVerdict = this.parseJudgePlainTextOutput(content);
      return (
        plainVerdict ?? {
          decision: JudgeDecision.UNAVAILABLE,
          summary: 'The judge could not complete a review.',
          reasoning: 'The judge response could not be parsed.',
          confidence: 0,
          response: '',
          responseType: 'unavailable',
          recommendedChanges: [],
          wasFallback: true,
          fallbackState: 'failed',
        }
      );
    }
  }

  private extractJudgeJsonOrThrow(content: string): Record<string, unknown> {
    let jsonStr = content.trim();
    // Linear fence and brace reads (2026-11-29): the two regexes they replace
    // were quadratic on a long judge reply with an unclosed fence or brace.
    const fencedBody = firstFencedBlock(jsonStr);
    if (fencedBody !== null && fencedBody.length > 0) {
      jsonStr = fencedBody.trim();
    }
    const jsonObject = firstToLastBraceSpan(jsonStr);
    if (jsonObject === null) {
      throw new Error('No JSON object found');
    }
    return JSON.parse(jsonObject) as Record<string, unknown>;
  }

  private assertValidDecision(decision: unknown): void {
    if (
      decision !== JudgeDecision.ACCEPT &&
      decision !== JudgeDecision.REVISE &&
      decision !== JudgeDecision.ESCALATE &&
      decision !== JudgeDecision.UNAVAILABLE
    ) {
      throw new Error(`Invalid decision: ${String(decision)}`);
    }
  }

  private buildParsedVerdict(
    parsed: Record<string, unknown>,
    decision: JudgeDecision,
  ): ParsedJudgeVerdict {
    const summary = parsed['summary'];
    const reasoning = parsed['reasoning'];
    const confidence = parsed['confidence'];
    const response = parsed['response'];
    const responseType = parsed['responseType'];
    const recommendedChangesRaw = parsed['recommendedChanges'];
    let resolvedResponse: string;
    if (decision === JudgeDecision.ESCALATE) {
      resolvedResponse = 'A stronger answer is required for this request.';
    } else if (decision === JudgeDecision.UNAVAILABLE) {
      resolvedResponse = '';
    } else {
      resolvedResponse = 'The answer passed review.';
    }
    if (typeof response === 'string' && response.trim().length > 0) {
      resolvedResponse = response;
    }
    return {
      decision,
      summary:
        typeof summary === 'string' && summary.trim().length > 0
          ? summary
          : 'The judge completed a review of the answer.',
      reasoning: typeof reasoning === 'string' ? reasoning : 'No reasoning provided',
      confidence:
        typeof confidence === 'number'
          ? Math.max(0, Math.min(1, confidence))
          : JUDGE_CONFIDENCE_THRESHOLD,
      response: resolvedResponse,
      responseType: this.resolveJudgeResponseType(responseType, decision),
      recommendedChanges: Array.isArray(recommendedChangesRaw)
        ? recommendedChangesRaw.filter(
            (change): change is string => typeof change === 'string' && change.trim().length > 0,
          )
        : [],
    };
  }

  private resolveJudgeResponseType(
    responseType: unknown,
    decision: JudgeDecision,
  ): JudgeResponseType {
    if (
      responseType === 'summary' ||
      responseType === 'revised_answer' ||
      responseType === 'escalated_answer' ||
      responseType === 'verification_note' ||
      responseType === 'unavailable'
    ) {
      return responseType;
    }
    if (decision === JudgeDecision.ESCALATE) return 'escalated_answer';
    return decision === JudgeDecision.UNAVAILABLE ? 'unavailable' : 'verification_note';
  }

  private parseCriticOutput(content: string): {
    feedback: string[];
    score: number;
    summary: string;
    parseFailed: boolean;
  } {
    try {
      let jsonStr = content.trim();

      const fencedBody = firstFencedBlock(jsonStr);
      if (fencedBody !== null && fencedBody.length > 0) {
        jsonStr = fencedBody.trim();
      }

      const jsonObject = firstToLastBraceSpan(jsonStr);
      if (jsonObject === null) {
        throw new Error('No JSON object found');
      }

      const parsed = JSON.parse(jsonObject) as Record<string, unknown>;
      const feedback = Array.isArray(parsed['feedback'])
        ? (parsed['feedback'] as unknown[]).filter(
            (f): f is string => typeof f === 'string' && f.trim().length > 0,
          )
        : [];
      const score =
        typeof parsed['score'] === 'number' ? Math.max(0, Math.min(1, parsed['score'])) : 0.5;
      const summary =
        typeof parsed['summary'] === 'string' && parsed['summary'].trim().length > 0
          ? parsed['summary'].trim()
          : this.deriveSummaryFallback(feedback);

      return { feedback, score, summary, parseFailed: false };
    } catch {
      this.logger.warn(
        'parseCriticOutput: failed to parse critic output. Persisting parse-failure marker.',
      );
      return {
        feedback: [],
        score: CRITIC_PARSE_FAILURE_SCORE,
        summary: CRITIC_PARSE_FAILURE_SUMMARY,
        parseFailed: true,
      };
    }
  }

  private deriveSummaryFallback(feedback: string[]): string {
    return feedback.length === 0
      ? 'No critical issues detected.'
      : `Critic raised ${String(feedback.length)} note(s); see details for the full list.`;
  }

  /**
   * The question the judge and critic score against. An attachment-only turn
   * (rule 42 §18) is spelled out, or the judge scores relevance to "".
   */
  private extractUserPrompt(context: AssembledContext): string {
    return resolveContextTurnText(latestUserTurnText(context.threadMessages) ?? '', context);
  }
}
