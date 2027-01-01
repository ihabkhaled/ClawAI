import { randomUUID } from 'node:crypto';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import {
  type DeepResearchEvidence,
  DeepResearchJobSize,
  DeepResearchReportModel,
  DeepResearchReportOutcome,
} from '@claw/shared-types';

import { DeepResearchModelCallError } from '../../../common/errors';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { ChatThreadsRepository } from '../../chat-threads/repositories/chat-threads.repository';
import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import { DeepResearchClient } from '../clients/deep-research.client';
import { DeepResearchFallbackModelClient } from '../clients/deep-research-fallback-model.client';
import { ModelContextWindowClient } from '../clients/model-context-window.client';
import { ModelOutputLimitClient } from '../clients/model-output-limit.client';
import {
  DEEP_RESEARCH_CONTINUED_SUFFIX,
  DEEP_RESEARCH_DONE_PREFIX,
  DEEP_RESEARCH_LOCK_ACQUIRE_LUA,
  DEEP_RESEARCH_LOCK_RELEASE_LUA,
  DEEP_RESEARCH_LOCK_RENEW_LUA,
  DEEP_RESEARCH_MIN_SECTION_OUTPUT_TOKENS,
  DEEP_RESEARCH_PARTS_PREFIX,
  DEEP_RESEARCH_PLACEHOLDER_TEXT,
  DEEP_RESEARCH_PROMPT_FRAMING_TOKENS,
  DEEP_RESEARCH_SOURCES_ONLY_REASON,
  DEEP_RESEARCH_STREAM_RUN_PREFIX,
  DEEP_RESEARCH_WRITER_LOCK_PREFIX,
} from '../constants/deep-research.constants';
import { STREAM_RUN_LOCK_LOST_MESSAGE } from '../constants/stream-cancellation.constants';
import { reportTextFor } from '../constants/deep-research-sources-only-text.constants';
import { DeepResearchMessageState } from '../enums/deep-research-state.enum';
import { ChatMessagesRepository } from '../repositories/chat-messages.repository';
import { ChatStreamService } from '../services/chat-stream.service';
import { StreamCancellationService } from '../services/stream-cancellation.service';
import {
  DeepResearchClosingPart,
  DeepResearchLoopEnd,
  DeepResearchRewriteResult,
  DeepResearchTargetCheck,
  DeepResearchWriterOutcome,
} from '../enums/deep-research-writer-outcome.enum';
import type {
  DeepResearchMessageMeta,
  DeepResearchModelCall,
  DeepResearchSectionPlan,
  DeepResearchWrittenPart,
  PackedPlan,
} from '../types/deep-research.types';
import type {
  DeepResearchMessageTarget,
  DeepResearchReportResult,
  DeepResearchRewriteTarget,
  DeepResearchSourcesReady,
  WriterCheckpoint,
  WriterExtras,
  WriterFundedPick,
  WriterFunding,
  WriterKept,
  WriterLoop,
  WriterModel,
  WriterNextModel,
  WriterNumbers,
} from '../types/deep-research-writer.types';
import type {
  DeepResearchFundedJob,
  ReportMoney,
} from '../types/deep-research-report-funding.types';
import type { DeepResearchSecondReview } from '../types/deep-research-review.types';
import { checkpointText, readCheckpoint } from '../utilities/deep-research-checkpoint.utility';
import { sleep } from '../utilities/deep-research-sleep.utility';
import { cleanCitations } from '../utilities/deep-research-citations.utility';
import {
  continuationNote,
  firstModelOf,
  remainingSectionPlans,
} from '../utilities/deep-research-continuation.utility';
import { needsFundingGrant } from '../utilities/deep-research-funding.utility';
import { isLimitRefusal } from '../utilities/deep-research-limit.utility';
import {
  isBetterBudget,
  promptTokenCeiling,
  reportBudgetOf,
} from '../utilities/deep-research-report-budget.utility';
import {
  deepResearchTokens,
  evidenceBudgetTokens,
  packPlans,
  planSections,
} from '../utilities/deep-research-evidence.utility';
import {
  deepResearchMetadata,
  isFinalState,
  readDeepResearchMeta,
} from '../utilities/deep-research-metadata.utility';
import {
  disagreementsPrompt,
  reportSystemPrompt,
  sectionPrompt,
  summaryPrompt,
  unverifiedPrompt,
} from '../utilities/deep-research-prompt.utility';
import { narrationPart } from '../utilities/deep-research-narration.utility';
import { sectionsForWords, tokensFor, wordsIn } from '../utilities/deep-research-preflight.utility';
import {
  assembleReport,
  baseTitle,
  countWords,
  joinContinuedSections,
  sourcesOnlyMarkdown,
} from '../utilities/deep-research-report.utility';
import { DeepResearchModelRunnerManager } from './deep-research-model-runner.manager';
import { DeepResearchReportFundingManager } from './deep-research-report-funding.manager';
import { DeepResearchSecondReviewManager } from './deep-research-second-review.manager';
import { TurnShutdownManager } from './turn-shutdown.manager';
import type { InputJsonValue } from '../../../common/types/database-json.types';

/**
 * The report writer of a Deep research job (plan S08, CONTRACTS.md section 5): the consumer of
 * `research.deep_job.sources_ready`. It writes section by section with the model stored on the job, through the token
 * chokepoint (`DeepResearchModelRunnerManager`), so the report counts against the user's daily and monthly limits.
 *
 * Safe to run twice and on any replica: a Redis lock holds the right to write, a "done" marker makes a redelivered
 * event a no-op, and a message already in a final state is only re-sent to research-service, never re-written.
 * Nothing here records usage: the chokepoint does, or the job's own ledger when the job pays for its report.
 */
@Injectable()
export class DeepResearchReportWriterManager {
  private readonly logger = new Logger(DeepResearchReportWriterManager.name);

  constructor(
    private readonly client: DeepResearchClient,
    private readonly messages: ChatMessagesRepository,
    private readonly threads: ChatThreadsRepository,
    private readonly redis: RedisService,
    private readonly streams: ChatStreamService,
    private readonly cancellation: StreamCancellationService,
    private readonly runner: DeepResearchModelRunnerManager,
    private readonly contextWindow: ModelContextWindowClient,
    private readonly outputLimit: ModelOutputLimitClient,
    private readonly fallbackModel: DeepResearchFallbackModelClient,
    @Optional() private readonly settings?: CachedSettingsReader,
    // Absent: a shutdown is not noticed, and the broker or research-service asks again later.
    @Optional() private readonly shutdown?: TurnShutdownManager,
    // Absent: a job that pays for its own report is refused before a model is called.
    @Optional() private readonly funding?: DeepResearchReportFundingManager,
    // Absent: no second review is written, and its money returns.
    @Optional() private readonly reviewer?: DeepResearchSecondReviewManager,
  ) {}

  /**
   * The model that writes: the one the job carries; for a job started without one, the model the user usually writes
   * with in this chat (when still usable), then the admin's writer list.
   */
  private async writerOf(
    payload: DeepResearchSourcesReady,
    carried: DeepResearchReportModel | null,
  ): Promise<DeepResearchReportModel | null> {
    if (carried !== null) {
      return carried;
    }
    const thread =
      payload.threadId === null
        ? null
        : await this.threads.findById(payload.threadId).catch(() => null);
    const usual =
      thread?.preferredProvider && thread.preferredModel
        ? { provider: thread.preferredProvider, model: thread.preferredModel }
        : null;
    const usualIsUsable =
      usual !== null && (await this.fallbackModel.isUsable(payload.ownerId, usual));
    return usualIsUsable ? usual : this.fallbackModel.resolve(payload.ownerId, null);
  }

  async handle(payload: DeepResearchSourcesReady): Promise<DeepResearchWriterOutcome> {
    const numbers = this.numbers();
    // A replica that is stopping starts nothing: another one is asked.
    if (this.isStopping()) {
      return DeepResearchWriterOutcome.BUSY;
    }
    if (await this.isDone(payload.jobId)) {
      // Delivered; a cost that could not be booked then is sent now.
      await this.bookCosts(payload, numbers);
      return DeepResearchWriterOutcome.ALREADY_DONE;
    }
    const token = randomUUID();
    if (!(await this.acquire(payload.jobId, token, numbers.lockTtlMs))) {
      this.logger.log(`handle: job ${payload.jobId} is being written by another replica`);
      return DeepResearchWriterOutcome.BUSY;
    }
    try {
      return await this.run(payload, token, numbers);
    } finally {
      await this.release(payload.jobId, token);
    }
  }

  private async run(
    received: DeepResearchSourcesReady,
    token: string,
    numbers: WriterNumbers,
  ): Promise<DeepResearchWriterOutcome> {
    const evidence = await this.client.readEvidence(
      received.jobId,
      received.ownerId,
      numbers.timeoutMs,
    );
    if (evidence === null) {
      // Not this user's job, cancelled, deleted or not ready: nothing to write and nothing to spend.
      this.logger.warn(`run: no evidence for job ${received.jobId}; nothing is written`);
      return DeepResearchWriterOutcome.JOB_GONE;
    }
    // The evidence says who pays. An event that says the job pays, for a job that does not, is refused as well: the
    // person would be billed for a report the event calls paid.
    const priced = needsFundingGrant(evidence);
    if (priced ? this.funding === undefined : received.priced === true) {
      this.logger.error(`run: job ${received.jobId} has no funding grant; no model is called`);
      return DeepResearchWriterOutcome.REFUSED_NO_GRANT;
    }
    const payload: DeepResearchSourcesReady = priced ? { ...received, priced } : received;
    let messageId = evidence.assistantMessageId ?? payload.assistantMessageId;
    let stored: DeepResearchMessageTarget | null = null;
    if (messageId !== null) {
      const target = await this.checkTarget(messageId, payload);
      if (target === DeepResearchTargetCheck.FOREIGN) {
        return DeepResearchWriterOutcome.REFUSED_FOREIGN;
      }
      if (target === DeepResearchTargetCheck.GONE) {
        // A deleted chat is no reason to fail: the job also lives on the Deep research page, so the report is written
        // and written back without a message. Only a deleted account (no evidence for the owner) stops it.
        messageId = null;
      } else {
        stored = target;
        if (isFinalState(target.meta.state) && payload.rewrite !== true) {
          // Already written: only the write-back is repeated.
          return this.resend(payload, target, numbers);
        }
      }
    }
    const chosen = this.withChoices(evidence, numbers, stored?.meta ?? null);
    await this.sayWorking(payload, numbers);
    return this.write({ payload, ...chosen, messageId, token });
  }

  /**
   * What the plan size and the user's own choices make of this job: the report's words (the size's setting, or the
   * smaller report the user chose), and the language chosen from the user's message at the start, which wins over the
   * planner's guess. A job started from the page has no message, so it keeps the evidence's language and the size's words.
   */
  private withChoices(
    evidence: DeepResearchEvidence,
    numbers: WriterNumbers,
    meta: DeepResearchMessageMeta | null,
  ): { evidence: DeepResearchEvidence; numbers: WriterNumbers; keep: WriterKept } {
    const fullWords = this.wordsFor(evidence.size);
    const words =
      meta?.reportWords !== undefined && meta.reportWords < fullWords
        ? meta.reportWords
        : fullWords;
    const keep: WriterKept = {
      ...(meta?.language === undefined ? {} : { language: meta.language }),
      ...(words < fullWords ? { reportWords: words } : {}),
    };
    return {
      evidence: meta?.language === undefined ? evidence : { ...evidence, language: meta.language },
      numbers: { ...numbers, reportWords: words, fullWords },
      keep,
    };
  }

  private wordsFor(size: DeepResearchJobSize | undefined): number {
    const s = chatSettingsRegistry.settings;
    return readChatSetting(
      this.settings,
      size === DeepResearchJobSize.LARGE
        ? s.deepResearchReportWordsLarge
        : s.deepResearchReportWords,
    );
  }

  /**
   * Regenerate on a finished report: writes it again from the same job's evidence, with the job's model, as ordinary
   * token spend through the chokepoint, also when the job paid for the first one: its price covers one report. No new job, no write-back. The old report comes back if the rewrite fails.
   * Returns once the rewrite has started; it runs in the background and streams like the first writing.
   */
  async rewrite(input: {
    userId: string;
    message: DeepResearchRewriteTarget;
  }): Promise<DeepResearchRewriteResult> {
    const meta = readDeepResearchMeta(input.message.metadata);
    if (meta === null) {
      return DeepResearchRewriteResult.SOURCES_GONE;
    }
    const numbers = this.numbers();
    const evidence = await this.client.readEvidence(meta.jobId, input.userId, numbers.timeoutMs);
    if (
      !evidence?.model ||
      (needsFundingGrant(evidence) && (this.funding === undefined || !isFinalState(meta.state)))
    ) {
      return DeepResearchRewriteResult.SOURCES_GONE;
    }
    const token = randomUUID();
    if (!(await this.acquire(meta.jobId, token, numbers.lockTtlMs))) {
      return DeepResearchRewriteResult.BUSY;
    }
    const payload: DeepResearchSourcesReady = {
      jobId: meta.jobId,
      ownerId: input.userId,
      threadId: input.message.threadId,
      assistantMessageId: input.message.id,
      rewrite: true,
    };
    const chosen = this.withChoices(evidence, numbers, meta);
    await this.messages.updateAssistantContent(input.message.id, {
      content: DEEP_RESEARCH_PLACEHOLDER_TEXT,
      metadata: deepResearchMetadata({
        jobId: meta.jobId,
        state: DeepResearchMessageState.WRITING,
        ...chosen.keep,
        ...narrationPart('WRITING'),
      }),
    });
    void this.runRewrite({ payload, ...chosen, token, previous: input.message });
    return DeepResearchRewriteResult.STARTED;
  }

  private async runRewrite(input: {
    payload: DeepResearchSourcesReady;
    evidence: DeepResearchEvidence;
    token: string;
    numbers: WriterNumbers;
    keep: WriterKept;
    previous: DeepResearchRewriteTarget;
  }): Promise<void> {
    const { payload, previous } = input;
    let outcome: DeepResearchWriterOutcome = DeepResearchWriterOutcome.FAILED;
    try {
      outcome = await this.write({ ...input, messageId: previous.id });
    } catch (error: unknown) {
      this.logger.warn(
        `runRewrite: job ${payload.jobId} - ${error instanceof Error ? error.message : 'error'}`,
      );
    } finally {
      if (
        outcome === DeepResearchWriterOutcome.FAILED ||
        outcome === DeepResearchWriterOutcome.BUSY
      ) {
        // The first report is still the best one there is.
        await this.messages.updateAssistantContent(previous.id, {
          content: previous.content,
          metadata: previous.metadata as InputJsonValue,
        });
        this.streams.emitCompletion(
          payload.threadId ?? previous.threadId,
          input.evidence.model?.provider ?? '',
          input.evidence.model?.model ?? '',
        );
      }
      await this.release(payload.jobId, input.token);
    }
  }

  /** The message this job writes into: its content and metadata, or why it cannot be written into. */
  private async checkTarget(
    messageId: string,
    payload: DeepResearchSourcesReady,
  ): Promise<DeepResearchTargetCheck | DeepResearchMessageTarget> {
    const message = await this.messages.findById(messageId);
    if (message === null) {
      return DeepResearchTargetCheck.GONE;
    }
    const meta = readDeepResearchMeta(message.metadata);
    const thread = await this.threads.findById(message.threadId);
    if (
      thread === null ||
      thread.userId !== payload.ownerId ||
      meta === null ||
      meta.jobId !== payload.jobId
    ) {
      // Another user's job id, or a message that is not this job's: never written into.
      this.logger.warn(`checkTarget: job ${payload.jobId} does not own message ${messageId}`);
      return DeepResearchTargetCheck.FOREIGN;
    }
    return { content: message.content, meta };
  }

  private async resend(
    payload: DeepResearchSourcesReady,
    target: DeepResearchMessageTarget,
    numbers: WriterNumbers,
  ): Promise<DeepResearchWriterOutcome> {
    const { content, meta } = target;
    // The source list kept in the chat is no report: it is sent again as the failure it was, so the count and the price
    // go back to the user exactly as the first time (research-service's settlement rule).
    const sourcesOnly =
      meta.state === DeepResearchMessageState.PARTIAL &&
      meta.partialReason === DEEP_RESEARCH_SOURCES_ONLY_REASON;
    const failed = meta.state === DeepResearchMessageState.FAILED || sourcesOnly;
    await this.report(
      payload,
      failed
        ? { outcome: DeepResearchReportOutcome.FAILED }
        : {
            outcome: DeepResearchReportOutcome.WRITTEN,
            markdown: content,
            wordCount: countWords(content),
            partial: meta.state === DeepResearchMessageState.PARTIAL,
          },
      numbers,
    );
    if (sourcesOnly) {
      return DeepResearchWriterOutcome.SOURCES_ONLY;
    }
    return failed ? DeepResearchWriterOutcome.FAILED : DeepResearchWriterOutcome.WRITTEN;
  }

  private async write(input: {
    payload: DeepResearchSourcesReady;
    evidence: DeepResearchEvidence;
    messageId: string | null;
    token: string;
    numbers: WriterNumbers;
    keep: WriterKept;
  }): Promise<DeepResearchWriterOutcome> {
    const { payload } = input;
    const chosen = await this.writerOf(input.payload, input.evidence.model);
    if (chosen === null) {
      return this.finish({ ...input, parts: [], end: DeepResearchLoopEnd.FAILED, model: null });
    }
    const evidence = { ...input.evidence, model: chosen };
    const controller = this.cancellation.register(
      `${DEEP_RESEARCH_STREAM_RUN_PREFIX}${payload.jobId}`,
    );
    // The lock lives about two minutes and is renewed here while a section is being written: a writer that died
    // frees the job soon, and one that finds the lock is no longer its own stops before it spends or writes more.
    const lock = { lost: false };
    const beat = setInterval(
      () => {
        void this.keepLock(input, lock, controller);
      },
      Math.max(1000, Math.floor(input.numbers.lockTtlMs / 3)),
    );
    try {
      let model: WriterModel = { ...evidence.model, usedFallback: false };
      // A writer that was stopped by a restart left its finished sections: they are not written or paid again.
      const saved = payload.rewrite === true ? null : await this.savedSections(payload.jobId);
      const resume = saved === null ? {} : { resume: saved };
      const payingJob = this.payingJobOf(payload, input.numbers);
      let funded: WriterFunding | undefined;
      if (payingJob !== undefined) {
        const others = await this.fallbackModel.usableWriters(payload.ownerId, chosen);
        const pick = await this.fundedPick({ ...input, ...resume }, payingJob, [chosen, ...others]);
        if (lock.lost) {
          return DeepResearchWriterOutcome.BUSY;
        }
        if (pick === null) {
          // Not one more section fits the money, or the job no longer waits: what is there is delivered.
          const parts = saved?.parts ?? [];
          return await this.finish({ ...input, parts, end: DeepResearchLoopEnd.LIMIT, model });
        }
        model = { ...pick.model, usedFallback: pick.model !== chosen };
        ({ funded } = pick);
      }
      const written = await this.sectionsWithFallback(
        { ...input, model, signal: controller.signal, ...resume, ...(funded && { funded }) },
        payingJob,
        lock,
      );
      const { loop } = written;
      model = written.model;
      if (lock.lost) {
        return DeepResearchWriterOutcome.BUSY;
      }
      const review =
        payingJob === undefined
          ? null
          : await this.secondReview(
              { ...input, evidence, model, signal: controller.signal },
              payingJob,
              loop,
            );
      return await this.finish({
        ...input,
        ...(review === null ? {} : { review }),
        parts: loop.parts,
        end: loop.end,
        model,
        ...(loop.extras === undefined ? {} : { extras: loop.extras }),
      });
    } finally {
      clearInterval(beat);
      this.cancellation.release(`${DEEP_RESEARCH_STREAM_RUN_PREFIX}${payload.jobId}`);
    }
  }

  /** Another model checks the sections, when the job bought that and there is a whole report to check. */
  private async secondReview(
    run: {
      evidence: DeepResearchEvidence;
      numbers: WriterNumbers;
      model: WriterModel;
      signal: AbortSignal;
      payload: DeepResearchSourcesReady;
    },
    job: DeepResearchFundedJob,
    loop: WriterLoop,
  ): Promise<DeepResearchSecondReview | null> {
    const { evidence, numbers, signal } = run;
    const whole =
      loop.end === DeepResearchLoopEnd.COMPLETE || loop.end === DeepResearchLoopEnd.LIMIT;
    if (evidence.secondReview !== true || this.reviewer === undefined || !whole) {
      return null;
    }
    const others = await this.fallbackModel.usableWriters(run.payload.ownerId, run.model);
    const other = others.at(0);
    if (other === undefined || loop.parts.length === 0 || signal.aborted) {
      return null;
    }
    const window = await this.windowFor(other, numbers);
    const words = Math.ceil(numbers.reportWords / 5);
    return this.reviewer.review({
      job,
      evidence,
      report: joinContinuedSections(loop.parts)
        .map((part) => `## ${part.title}\n${part.markdown}`)
        .join('\n\n'),
      model: other,
      excerptChars: numbers.excerptChars,
      evidenceTokens: window.budget,
      outputTokens: Math.min(window.output, tokensFor(words)),
      words,
      signal,
    });
  }

  /** The sections, and once more from the failed one with a fallback model when the chosen one could not write. */
  private async sectionsWithFallback(
    input: Parameters<DeepResearchReportWriterManager['sections']>[0],
    payingJob: Parameters<DeepResearchReportWriterManager['nextModel']>[1],
    lock: { lost: boolean },
  ): Promise<{
    loop: Awaited<ReturnType<DeepResearchReportWriterManager['sections']>>;
    model: WriterModel;
  }> {
    const { model } = input;
    const loop = await this.sections(input);
    if (lock.lost || loop.end !== DeepResearchLoopEnd.FAILED) {
      return { loop, model };
    }
    // Only the section that failed and the ones after it are written again; finished sections stay.
    const resume = { parts: loop.parts, plans: loop.plans };
    const failed = { provider: model.provider, model: model.model };
    const next = await this.nextModel({ ...input, resume }, payingJob, failed);
    if (next === null) {
      return { loop, model };
    }
    const fallback = { ...next.model, usedFallback: true, first: failed };
    const retried = await this.sections({
      ...input,
      model: fallback,
      resume,
      funded: next.funded,
    });
    return { loop: retried, model: fallback };
  }

  /** One heartbeat: renew the lock; when it is no longer ours, say so and abort the model call in flight. */
  private async keepLock(
    input: { payload: DeepResearchSourcesReady; token: string; numbers: WriterNumbers },
    lock: { lost: boolean },
    controller: AbortController,
  ): Promise<void> {
    const kept = await this.renew(input.payload.jobId, input.token, input.numbers.lockTtlMs).catch(
      () => true,
    );
    if (!kept) {
      lock.lost = true;
      controller.abort(new DOMException(STREAM_RUN_LOCK_LOST_MESSAGE, 'AbortError'));
      return;
    }
    if (!this.isStopping()) {
      await this.sayWorking(input.payload, input.numbers);
    }
  }

  /** Tells research-service the report is still being written, so its window does not end the job. Best effort. */
  private async sayWorking(
    payload: DeepResearchSourcesReady,
    numbers: WriterNumbers,
  ): Promise<void> {
    if (payload.rewrite === true) {
      return;
    }
    try {
      await this.client.reportProgress(payload.jobId, payload.ownerId, numbers.timeoutMs);
    } catch (error: unknown) {
      this.logger.debug(
        `sayWorking: job ${payload.jobId} - ${error instanceof Error ? error.message : 'error'}`,
      );
    }
  }

  private isStopping(): boolean {
    return this.shutdown?.isStopping === true;
  }

  private async savedSections(jobId: string): Promise<WriterCheckpoint | null> {
    try {
      return readCheckpoint(
        await this.redis.getClient().get(`${DEEP_RESEARCH_PARTS_PREFIX}${jobId}`),
      );
    } catch (error: unknown) {
      this.logger.warn(`savedSections: job ${jobId} - ${String(error)}`);
      return null;
    }
  }

  private async saveSections(
    jobId: string,
    checkpoint: WriterCheckpoint,
    numbers: WriterNumbers,
  ): Promise<void> {
    try {
      await this.redis
        .getClient()
        .set(
          `${DEEP_RESEARCH_PARTS_PREFIX}${jobId}`,
          checkpointText(checkpoint),
          'EX',
          Math.ceil(numbers.doneTtlMs / 1000),
        );
    } catch (error: unknown) {
      this.logger.warn(`saveSections: job ${jobId} - ${String(error)}`);
    }
  }

  /** The model that goes on when `failed` could not write a section, with its plan when the job pays. */
  private async nextModel(
    run: {
      payload: DeepResearchSourcesReady;
      evidence: DeepResearchEvidence;
      numbers: WriterNumbers;
      resume: WriterCheckpoint;
    },
    payingJob: DeepResearchFundedJob | undefined,
    failed: DeepResearchReportModel,
  ): Promise<WriterNextModel | null> {
    const { ownerId } = run.payload;
    if (payingJob !== undefined) {
      const others = await this.fallbackModel.usableWriters(ownerId, failed);
      return this.fundedPick(run, payingJob, others);
    }
    const model = await this.fallbackModel.resolve(ownerId, failed);
    return model === null ? null : { model };
  }

  /** The job as the payer of its report; undefined when the person's allowance pays, as it does for a rewrite. */
  private payingJobOf(
    payload: DeepResearchSourcesReady,
    numbers: WriterNumbers,
  ): DeepResearchFundedJob | undefined {
    return payload.priced === true
      ? {
          jobId: payload.jobId,
          userId: payload.ownerId,
          timeoutMs: numbers.timeoutMs,
          keepMs: numbers.doneTtlMs,
        }
      : undefined;
  }

  /** Sends the costs of a paying job that are not booked yet. */
  private async bookCosts(
    payload: DeepResearchSourcesReady,
    numbers: WriterNumbers,
  ): Promise<void> {
    const job = this.payingJobOf(payload, numbers);
    if (job !== undefined) {
      await this.funding?.flush(job);
    }
  }

  /**
   * The model and the length a paying job's money covers: the first model, in order, that can write the full report,
   * else the one whose plan answers the most. Null when no model can write one more section.
   */
  private async fundedPick(
    run: {
      evidence: DeepResearchEvidence;
      numbers: WriterNumbers;
      resume?: WriterCheckpoint;
    },
    job: DeepResearchFundedJob,
    candidates: readonly DeepResearchReportModel[],
  ): Promise<WriterFundedPick | null> {
    // A cost that was not booked is still held, and would count against this report.
    await this.funding?.flush(job);
    const terms = (await this.funding?.terms(job, candidates)) ?? null;
    if (terms === null) {
      return null;
    }
    let best: WriterFundedPick | null = null;
    for (const model of candidates) {
      const rate = terms.models.find(
        (row) => row.provider === model.provider && row.model === model.model,
      );
      const plan =
        rate === undefined
          ? null
          : await this.fundedPlan(run, model, { reserveMicroUsd: terms.reserveMicroUsd, rate });
      if (plan === null || !isBetterBudget(plan.budget, best?.funded.budget ?? null)) {
        continue;
      }
      best = { model, funded: { job, ...plan } };
      if (plan.budget.full) {
        return best;
      }
    }
    return best;
  }

  private async fundedPlan(
    run: { evidence: DeepResearchEvidence; numbers: WriterNumbers; resume?: WriterCheckpoint },
    model: DeepResearchReportModel,
    money: ReportMoney,
  ): Promise<Omit<WriterFunding, 'job'> | null> {
    const { evidence, numbers, resume } = run;
    const window = await this.windowFor(model, numbers);
    const finished = resume?.parts ?? [];
    const full = this.capSections(this.planFor(evidence, resume, window.budget, numbers), numbers);
    const largest = Math.max(
      0,
      ...full.plans.map((plan) => deepResearchTokens(plan.packed.fenced)),
    );
    const continuation =
      finished.length === 0
        ? undefined
        : continuationNote(full.plans, finished, numbers.excerptChars);
    const system =
      promptTokenCeiling(reportSystemPrompt(evidence.language)) +
      DEEP_RESEARCH_PROMPT_FRAMING_TOKENS;
    const headings = [...finished.map((part) => part.markdown), ...full.plans.map((p) => p.title)];
    const budget = reportBudgetOf({
      ...money,
      sectionsFor: (share) =>
        (share === 1
          ? full.plans
          : this.capSections(
              this.planFor(
                evidence,
                resume,
                Math.floor(Math.min(window.budget, largest) * share),
                numbers,
              ),
              numbers,
            ).plans
        ).slice(finished.length),
      sectionPromptTokens: (plan) =>
        system +
        promptTokenCeiling(this.sectionPromptOf(evidence, plan, numbers.reportWords, continuation)),
      closingPromptTokens:
        system +
        promptTokenCeiling(
          unverifiedPrompt({
            topic: evidence.topic,
            sections: headings.join('\n\n'),
            notes: [],
            words: numbers.reportWords,
          }),
        ),
      maxOutputTokens: window.output,
      neededOutputFor: (sections) =>
        Math.min(
          window.output,
          tokensFor(this.sectionWords(numbers, finished.length + sections, window.output)),
        ),
    });
    return budget === null ? null : { budget, leftOutByChoice: full.leftOut };
  }

  private sectionPromptOf(
    evidence: DeepResearchEvidence,
    plan: PackedPlan,
    words: number,
    continuation: string | undefined,
  ): string {
    return sectionPrompt({
      topic: evidence.topic,
      focus: evidence.focus,
      question: plan.question,
      sectionTitle: plan.title,
      words,
      evidence: plan.packed.fenced,
      leftOut: plan.packed.leftOut,
      ...(continuation === undefined ? {} : { continuation }),
    });
  }

  /** Sections, then the closing parts. Never throws for a model failure: it says how it ended. */
  private async sections(input: {
    payload: DeepResearchSourcesReady;
    evidence: DeepResearchEvidence;
    messageId: string | null;
    token: string;
    numbers: WriterNumbers;
    keep: WriterKept;
    model: WriterModel;
    signal: AbortSignal;
    resume?: { parts: readonly DeepResearchWrittenPart[]; plans: readonly PackedPlan[] };
    /** Set when the job pays: the plan its money covers. */
    funded?: WriterFunding;
  }): Promise<WriterLoop> {
    const { payload, evidence, numbers, model, signal, funded } = input;
    const call =
      funded === undefined
        ? this.runner.forRun(payload.ownerId, signal)
        : this.runner.forRun(payload.ownerId, signal, funded.job);
    const {
      plans: packed,
      leftOut,
      output,
    } = funded === undefined
      ? await this.userPaidPlan(evidence, input.resume, model, numbers)
      : {
          plans: [
            ...(input.resume?.plans.slice(0, input.resume.parts.length) ?? []),
            ...funded.budget.plans,
          ],
          leftOut: funded.leftOutByChoice,
          output: funded.budget.outputTokens,
        };
    const system = reportSystemPrompt(evidence.language);
    const known = new Set(evidence.sources.map((source) => source.index));
    const words = this.sectionWords(numbers, packed.length, output);
    const finished = input.resume?.parts ?? [];
    const parts: DeepResearchWrittenPart[] = [...finished];
    const retries = numbers.retries;
    const continuation =
      finished.length === 0 ? undefined : continuationNote(packed, finished, numbers.excerptChars);
    if (finished.length === 0 && payload.rewrite !== true) {
      // The card says "writing" from the first moment, not only after the first section is done.
      await this.progress(input, parts, packed.length);
    }

    for (const [position, plan] of packed.entries()) {
      if (position < finished.length) {
        continue;
      }
      const stop = await this.beforeSection(input, parts, packed.length);
      if (stop !== null) {
        return { parts, end: stop, plans: packed };
      }
      const written = await this.writeWithRetries(
        call,
        model,
        system,
        this.sectionPromptOf(evidence, plan, words, continuation),
        output,
        retries,
        input,
      );
      if (typeof written === 'string') {
        return { parts, end: written, plans: packed };
      }
      parts.push({ title: plan.title, markdown: cleanCitations(written.content, known).text });
      if (payload.rewrite !== true) {
        await this.saveSections(payload.jobId, { parts, plans: packed }, numbers);
      }
      await this.progress(input, parts, packed.length);
    }
    return {
      ...(await this.closing(input, parts, call, system, known, output, leftOut)),
      plans: packed,
    };
  }

  /** The sections and their length when the person's allowance pays: what the model's window holds. */
  private async userPaidPlan(
    evidence: DeepResearchEvidence,
    resume: { parts: readonly DeepResearchWrittenPart[]; plans: readonly PackedPlan[] } | undefined,
    model: WriterModel,
    numbers: WriterNumbers,
  ): Promise<{ plans: PackedPlan[]; leftOut: number; output: number }> {
    const window = await this.windowFor(model, numbers);
    const planned = this.planFor(evidence, resume, window.budget, numbers);
    return { ...this.capSections(planned, numbers), output: window.output };
  }

  /**
   * A smaller report (N1) has fewer sections in the same share as its words, so it really costs fewer tokens. The
   * sections cut are counted and the "what could not be verified" part says so; a full report is never cut.
   */
  private capSections(
    plans: PackedPlan[],
    numbers: WriterNumbers,
  ): { plans: PackedPlan[]; leftOut: number } {
    if (numbers.reportWords >= numbers.fullWords) {
      return { plans, leftOut: 0 };
    }
    const cap = sectionsForWords(numbers.estimatedSections, numbers.fullWords, numbers.reportWords);
    return { plans: plans.slice(0, cap), leftOut: Math.max(0, plans.length - cap) };
  }

  /** Disagreements, what could not be verified, summary: each reads the written sections, never the sources. */
  private async closing(
    input: {
      payload: DeepResearchSourcesReady;
      evidence: DeepResearchEvidence;
      numbers: WriterNumbers;
      model: WriterModel;
      funded?: WriterFunding;
    },
    parts: DeepResearchWrittenPart[],
    call: DeepResearchModelCall,
    system: string,
    known: ReadonlySet<number>,
    outputTokens: number,
    leftOutSections: number,
  ): Promise<Omit<WriterLoop, 'plans'>> {
    const { evidence, numbers, model, funded } = input;
    const sections = joinContinuedSections(parts)
      .map((part) => `## ${part.title}\n${part.markdown}`)
      .join('\n\n');
    const planned = Math.max(100, Math.floor(numbers.reportWords / 10));
    const share = funded === undefined ? planned : Math.min(planned, wordsIn(outputTokens));
    const notes = [
      `${String(evidence.coverage.pagesNotOpened)} pages could not be opened.`,
      ...(leftOutSections > 0
        ? [
            `This report is shorter by the reader's choice: ${String(leftOutSections)} sub-questions were left out.`,
          ]
        : []),
      ...(funded === undefined ? [] : this.moneyNotes(funded)),
      ...(evidence.sources.some((source) => source.readRoute === 'SNIPPET')
        ? ['Some sources were seen only as a search snippet.']
        : []),
    ];
    const extras = new Map<DeepResearchClosingPart, string | null>([
      [DeepResearchClosingPart.DISAGREEMENTS, null],
      [DeepResearchClosingPart.UNVERIFIED, null],
      [DeepResearchClosingPart.SUMMARY, null],
    ]);
    const jobs: Array<[DeepResearchClosingPart, string]> = [
      [
        DeepResearchClosingPart.DISAGREEMENTS,
        disagreementsPrompt({ topic: evidence.topic, sections, words: share }),
      ],
      [
        DeepResearchClosingPart.UNVERIFIED,
        unverifiedPrompt({ topic: evidence.topic, sections, notes, words: share }),
      ],
      [
        DeepResearchClosingPart.SUMMARY,
        summaryPrompt({ topic: evidence.topic, sections, words: share }),
      ],
    ];
    for (const [name, prompt] of jobs) {
      const written = await this.writeWithRetries(
        call,
        model,
        system,
        prompt,
        outputTokens,
        numbers.retries,
        input,
      );
      if (typeof written === 'string') {
        // The sections are complete; a limit or a stop ends the closing parts and the report is marked partial.
        const end = written === DeepResearchLoopEnd.FAILED ? DeepResearchLoopEnd.COMPLETE : written;
        return { parts, end, extras };
      }
      extras.set(name, cleanCitations(written.content, known).text);
    }
    return { parts, end: DeepResearchLoopEnd.COMPLETE, extras };
  }

  /** What a paid report says it left out because the job's money did not cover it. */
  private moneyNotes({ budget }: WriterFunding): string[] {
    return [
      ...(budget.leftOut > 0
        ? [`The job's cost limit left no room for ${String(budget.leftOut)} sub-questions.`]
        : []),
      ...(budget.unreadSources > 0
        ? [
            `The job's cost limit left no room for ${String(budget.unreadSources)} of the collected sources.`,
          ]
        : []),
    ];
  }

  private async writeWithRetries(
    call: DeepResearchModelCall,
    model: WriterModel,
    system: string,
    prompt: string,
    outputTokens: number,
    retries: number,
    run: { numbers: WriterNumbers; signal?: AbortSignal },
  ): Promise<{ content: string } | DeepResearchLoopEnd> {
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      if (attempt > 0) {
        await sleep(run.numbers.retryDelayMs * attempt);
      }
      // A release is stopping this replica: the call is not made or is not believed, and another writer goes on.
      if (this.isStopping()) {
        return DeepResearchLoopEnd.LOST_LOCK;
      }
      if (run.signal?.aborted === true) {
        return DeepResearchLoopEnd.STOPPED;
      }
      try {
        const reply = await call({
          provider: model.provider,
          model: model.model,
          system,
          prompt,
          maxOutputTokens: outputTokens,
        });
        return { content: reply.content };
      } catch (error: unknown) {
        if (error instanceof DeepResearchModelCallError && error.stopped) {
          return DeepResearchLoopEnd.STOPPED;
        }
        if (isLimitRefusal(error)) {
          return DeepResearchLoopEnd.LIMIT;
        }
        if (this.isStopping()) {
          return DeepResearchLoopEnd.LOST_LOCK;
        }
        this.logger.warn(
          `writeWithRetries: attempt ${String(attempt + 1)} failed - ${error instanceof Error ? error.message : 'error'}`,
        );
      }
    }
    return DeepResearchLoopEnd.FAILED;
  }

  /** Before each section: still our lock, still a chat to write into, not stopped. */
  private async beforeSection(
    input: {
      payload: DeepResearchSourcesReady;
      messageId: string | null;
      token: string;
      numbers: WriterNumbers;
      signal: AbortSignal;
    },
    _parts: readonly DeepResearchWrittenPart[],
    _total: number,
  ): Promise<DeepResearchLoopEnd | null> {
    if (input.signal.aborted) {
      return DeepResearchLoopEnd.STOPPED;
    }
    if (!(await this.renew(input.payload.jobId, input.token, input.numbers.lockTtlMs))) {
      return DeepResearchLoopEnd.LOST_LOCK;
    }
    return null;
  }

  /** Stores what is written so far in the message and streams the new section to the chat. */
  private async progress(
    input: {
      payload: DeepResearchSourcesReady;
      evidence: DeepResearchEvidence;
      messageId: string | null;
      model: WriterModel;
      keep: WriterKept;
    },
    parts: readonly DeepResearchWrittenPart[],
    total: number,
  ): Promise<void> {
    const { messageId, model, payload } = input;
    if (messageId === null) {
      return;
    }
    const content =
      parts.length === 0
        ? DEEP_RESEARCH_PLACEHOLDER_TEXT
        : joinContinuedSections(parts)
            .map((part) => `## ${part.title}\n\n${part.markdown}`)
            .join('\n\n');
    const stored = await this.messages.updateAssistantContent(messageId, {
      content,
      provider: model.provider,
      model: model.model,
      metadata: deepResearchMetadata({
        jobId: payload.jobId,
        state: DeepResearchMessageState.WRITING,
        provider: model.provider,
        model: model.model,
        usedFallback: model.usedFallback,
        ...firstModelOf(model),
        sectionsDone: parts.length,
        sectionsTotal: total,
        ...input.keep,
        ...narrationPart('WRITING', { done: parts.length, total }),
      }),
    });
    const last = parts.at(-1);
    // A further pass of the same section streams its text only, under the heading already on screen.
    const continues =
      last !== undefined && baseTitle(parts.at(-2)?.title ?? '') === baseTitle(last.title);
    if (stored && payload.threadId !== null && last !== undefined) {
      this.streams.emitContentDelta(payload.threadId, {
        provider: model.provider,
        model: model.model,
        streamRunId: `${DEEP_RESEARCH_STREAM_RUN_PREFIX}${payload.jobId}`,
        messageId,
        delta: continues ? `${last.markdown}\n\n` : `## ${last.title}\n\n${last.markdown}\n\n`,
        accumulatedChars: content.length,
      });
    }
  }

  /** Final markdown, the message, the stream's end and the write-back. */
  private async finish(input: {
    payload: DeepResearchSourcesReady;
    evidence: DeepResearchEvidence;
    messageId: string | null;
    numbers: WriterNumbers;
    keep: WriterKept;
    parts: DeepResearchWrittenPart[];
    end: DeepResearchLoopEnd;
    model: WriterModel | null;
    extras?: WriterExtras;
    review?: DeepResearchSecondReview;
  }): Promise<DeepResearchWriterOutcome> {
    const { payload, evidence, messageId, numbers, parts, end, model } = input;
    if (end === DeepResearchLoopEnd.LOST_LOCK) {
      // Another replica took the job over; it owns the write-back.
      return DeepResearchWriterOutcome.BUSY;
    }
    if (parts.length === 0 || model === null) {
      return this.withoutReport({ ...input, model });
    }
    // Sections written before the chosen model and the fallback both failed are a real, partial report: delivered.
    const extras: WriterExtras = input.extras ?? new Map();
    const summary = extras.get(DeepResearchClosingPart.SUMMARY) ?? null;
    const partial = end !== DeepResearchLoopEnd.COMPLETE || summary === null;
    const markdown = assembleReport({
      summary,
      sections: parts,
      disagreements: extras.get(DeepResearchClosingPart.DISAGREEMENTS) ?? null,
      unverified: extras.get(DeepResearchClosingPart.UNVERIFIED) ?? null,
      evidence,
      partialNote: partial ? reportTextFor(evidence.language).partial : null,
      ...(input.review === undefined ? {} : { review: input.review }),
    });
    const wordCount = countWords(markdown);
    await this.storeFinal({
      messageId,
      payload,
      model,
      markdown,
      wordCount,
      partial,
      end,
      keep: input.keep,
    });
    await this.report(
      payload,
      {
        outcome: DeepResearchReportOutcome.WRITTEN,
        markdown,
        provider: model.provider,
        model: model.model,
        wordCount,
        partial,
      },
      numbers,
    );
    return partial ? DeepResearchWriterOutcome.PARTIAL : DeepResearchWriterOutcome.WRITTEN;
  }

  /**
   * No section could be written (plan P7, last fallback). A rewrite keeps the first report. Otherwise the chat gets the
   * job's organised source list with its notes, as a partial message, and research-service is told the report failed:
   * its settlement rule releases the count and the price for a list of sources without a report, so the user is not
   * charged for a report that never existed, and the job keeps the same list and notes on the Deep research page.
   * A job that collected no source at all gets the plain failure text.
   */
  private async withoutReport(input: {
    payload: DeepResearchSourcesReady;
    evidence: DeepResearchEvidence;
    messageId: string | null;
    numbers: WriterNumbers;
    keep: WriterKept;
    model: WriterModel | null;
  }): Promise<DeepResearchWriterOutcome> {
    const { payload, evidence, messageId, numbers, model } = input;
    if (payload.rewrite === true) {
      return DeepResearchWriterOutcome.FAILED;
    }
    if (evidence.sources.length === 0) {
      await this.failMessage(messageId, payload.jobId, model, evidence.language);
      await this.report(payload, { outcome: DeepResearchReportOutcome.FAILED }, numbers);
      return DeepResearchWriterOutcome.FAILED;
    }
    const markdown = sourcesOnlyMarkdown(evidence, input.keep.language);
    if (messageId !== null) {
      await this.messages.updateAssistantContent(messageId, {
        content: markdown,
        ...(model === null ? {} : { provider: model.provider, model: model.model }),
        metadata: deepResearchMetadata({
          jobId: payload.jobId,
          state: DeepResearchMessageState.PARTIAL,
          partialReason: DEEP_RESEARCH_SOURCES_ONLY_REASON,
          ...(model === null
            ? {}
            : { provider: model.provider, model: model.model, usedFallback: model.usedFallback }),
          wordCount: countWords(markdown),
          ...input.keep,
        }),
      });
      if (payload.threadId !== null) {
        this.streams.emitCompletion(payload.threadId, model?.provider ?? '', model?.model ?? '');
      }
    }
    await this.report(payload, { outcome: DeepResearchReportOutcome.FAILED }, numbers);
    return DeepResearchWriterOutcome.SOURCES_ONLY;
  }

  private async storeFinal(input: {
    messageId: string | null;
    payload: DeepResearchSourcesReady;
    model: WriterModel;
    markdown: string;
    wordCount: number;
    partial: boolean;
    end: DeepResearchLoopEnd;
    keep: WriterKept;
  }): Promise<void> {
    const { messageId, payload, model, markdown, wordCount, partial, end } = input;
    if (messageId === null) {
      return;
    }
    await this.messages.updateAssistantContent(messageId, {
      content: markdown,
      provider: model.provider,
      model: model.model,
      metadata: deepResearchMetadata({
        jobId: payload.jobId,
        state: partial ? DeepResearchMessageState.PARTIAL : DeepResearchMessageState.WRITTEN,
        provider: model.provider,
        model: model.model,
        usedFallback: model.usedFallback,
        ...firstModelOf(model),
        wordCount,
        ...(partial
          ? { partialReason: end === DeepResearchLoopEnd.COMPLETE ? 'closing-parts' : end }
          : {}),
        ...input.keep,
      }),
    });
    if (payload.threadId !== null) {
      this.streams.emitCompletion(payload.threadId, model.provider, model.model);
    }
  }

  private async failMessage(
    messageId: string | null,
    jobId: string,
    model: WriterModel | null,
    language: string | null,
  ): Promise<void> {
    if (messageId === null) {
      return;
    }
    await this.messages.updateAssistantContent(messageId, {
      content: reportTextFor(language).failed,
      metadata: deepResearchMetadata({
        jobId,
        state: DeepResearchMessageState.FAILED,
        ...(model === null ? {} : { provider: model.provider, model: model.model }),
      }),
    });
  }

  /** Writes the result to research-service, then marks the job done. A 5xx throws, so the event is redelivered. */
  private async report(
    payload: DeepResearchSourcesReady,
    result: DeepResearchReportResult,
    numbers: WriterNumbers,
  ): Promise<void> {
    if (payload.rewrite === true) {
      // A rewrite of a finished report: research-service already holds the job's outcome.
      return;
    }
    // Booked before the job is told it has its report: what it cost is then known when the job is settled.
    await this.bookCosts(payload, numbers);
    await this.client.writeBack(payload.jobId, payload.ownerId, result, numbers.timeoutMs);
    await this.redis
      .getClient()
      .set(
        `${DEEP_RESEARCH_DONE_PREFIX}${payload.jobId}`,
        '1',
        'EX',
        Math.ceil(numbers.doneTtlMs / 1000),
      );
    await this.redis
      .getClient()
      .del(`${DEEP_RESEARCH_PARTS_PREFIX}${payload.jobId}`)
      ?.catch(() => {});
    const job = this.payingJobOf(payload, numbers);
    if (job !== undefined) {
      const s = chatSettingsRegistry.settings;
      // The report is delivered; a cost still not booked is sent again beside it.
      void this.funding?.settleLater(job, {
        retries: readChatSetting(this.settings, s.deepResearchBusyRetries),
        delayMs: readChatSetting(this.settings, s.deepResearchBusyRetryDelayMs),
      });
    }
  }

  private async windowFor(
    model: DeepResearchReportModel,
    numbers: WriterNumbers,
  ): Promise<{ budget: number; output: number }> {
    const [contextTokens, maxOutput] = await Promise.all([
      this.contextWindow.findContextWindowTokens(model.provider, model.model),
      this.outputLimit.find(model.provider, model.model),
    ]);
    // An unknown window is read as the "small" threshold: fewer sources per section, never a prompt that overflows.
    const window = contextTokens ?? numbers.assumedWindowTokens;
    const output = Math.max(
      DEEP_RESEARCH_MIN_SECTION_OUTPUT_TOKENS,
      Math.min(numbers.sectionOutputTokens, maxOutput ?? numbers.sectionOutputTokens),
    );
    return { budget: evidenceBudgetTokens(window, output, numbers.windowPercent), output };
  }

  /**
   * The sections of this run. A fresh run packs every sub-question for the model's window. A continuation keeps the
   * sections already written (they own the sources they were written from) and re-splits only the rest for this
   * model's window, numbered after them.
   */
  private planFor(
    evidence: DeepResearchEvidence,
    resume: { parts: readonly DeepResearchWrittenPart[]; plans: readonly PackedPlan[] } | undefined,
    budget: number,
    numbers: WriterNumbers,
  ): PackedPlan[] {
    if (resume === undefined || resume.parts.length === 0) {
      return this.pack(planSections(evidence), budget, numbers);
    }
    const kept = resume.plans.slice(0, resume.parts.length);
    return [
      ...kept,
      ...this.pack(
        remainingSectionPlans(evidence, kept, DEEP_RESEARCH_CONTINUED_SUFFIX),
        budget,
        numbers,
      ),
    ];
  }

  private pack(
    plans: DeepResearchSectionPlan[],
    budget: number,
    numbers: WriterNumbers,
  ): PackedPlan[] {
    return packPlans(
      plans,
      budget,
      numbers.maxSourcesPerSection,
      numbers.excerptChars,
      DEEP_RESEARCH_CONTINUED_SUFFIX,
    );
  }

  private sectionWords(numbers: WriterNumbers, sections: number, outputTokens: number): number {
    const share = Math.floor((numbers.reportWords * 0.75) / Math.max(1, sections));
    return Math.max(100, Math.min(share, wordsIn(outputTokens)));
  }

  private numbers(): WriterNumbers {
    const s = chatSettingsRegistry.settings;
    return {
      reportWords: readChatSetting(this.settings, s.deepResearchReportWords),
      fullWords: readChatSetting(this.settings, s.deepResearchReportWords),
      estimatedSections: readChatSetting(this.settings, s.deepResearchEstimatedSections),
      sectionOutputTokens: readChatSetting(this.settings, s.deepResearchSectionOutputTokens),
      windowPercent: readChatSetting(this.settings, s.deepResearchEvidenceWindowPercent),
      retries: readChatSetting(this.settings, s.deepResearchSectionRetries),
      retryDelayMs: readChatSetting(this.settings, s.deepResearchSectionRetryDelayMs),
      lockTtlMs: readChatSetting(this.settings, s.deepResearchWriterLockTtlMs),
      doneTtlMs: readChatSetting(this.settings, s.deepResearchDoneMarkerTtlMs),
      timeoutMs: readChatSetting(this.settings, s.deepResearchStartTimeoutMs),
      maxSourcesPerSection: readChatSetting(this.settings, s.deepResearchMaxSourcesPerSection),
      excerptChars: readChatSetting(this.settings, s.deepResearchExcerptChars),
      assumedWindowTokens: readChatSetting(this.settings, s.deepResearchWarnSmallContextTokens),
    };
  }

  private async isDone(jobId: string): Promise<boolean> {
    return (await this.redis.getClient().get(`${DEEP_RESEARCH_DONE_PREFIX}${jobId}`)) !== null;
  }

  private async acquire(jobId: string, token: string, ttlMs: number): Promise<boolean> {
    const taken = await this.redis
      .getClient()
      .eval(
        DEEP_RESEARCH_LOCK_ACQUIRE_LUA,
        1,
        `${DEEP_RESEARCH_WRITER_LOCK_PREFIX}${jobId}`,
        token,
        String(ttlMs),
      );
    return Number(taken) === 1;
  }

  private async renew(jobId: string, token: string, ttlMs: number): Promise<boolean> {
    const kept = await this.redis
      .getClient()
      .eval(
        DEEP_RESEARCH_LOCK_RENEW_LUA,
        1,
        `${DEEP_RESEARCH_WRITER_LOCK_PREFIX}${jobId}`,
        token,
        String(ttlMs),
      );
    return Number(kept) === 1;
  }

  private async release(jobId: string, token: string): Promise<void> {
    await this.redis
      .getClient()
      .eval(DEEP_RESEARCH_LOCK_RELEASE_LUA, 1, `${DEEP_RESEARCH_WRITER_LOCK_PREFIX}${jobId}`, token)
      .catch((error: unknown) =>
        this.logger.warn(`release: lock of job ${jobId} not released - ${String(error)}`),
      );
  }
}
