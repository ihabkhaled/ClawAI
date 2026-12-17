import { randomUUID } from 'node:crypto';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import { type DeepResearchEvidence, DeepResearchReportOutcome } from '@claw/shared-types';

import { RedisService } from '../../../infrastructure/redis/redis.service';
import { ChatThreadsRepository } from '../../chat-threads/repositories/chat-threads.repository';
import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import { DeepResearchClient } from '../clients/deep-research.client';
import { DeepResearchFallbackModelClient } from '../clients/deep-research-fallback-model.client';
import { ModelContextWindowClient } from '../clients/model-context-window.client';
import { ModelOutputLimitClient } from '../clients/model-output-limit.client';
import {
  DEEP_RESEARCH_DONE_PREFIX,
  DEEP_RESEARCH_FAILED_TEXT,
  DEEP_RESEARCH_LOCK_ACQUIRE_LUA,
  DEEP_RESEARCH_LOCK_RELEASE_LUA,
  DEEP_RESEARCH_LOCK_RENEW_LUA,
  DEEP_RESEARCH_MIN_SECTION_OUTPUT_TOKENS,
  DEEP_RESEARCH_PARTIAL_NOTE,
  DEEP_RESEARCH_PLACEHOLDER_TEXT,
  DEEP_RESEARCH_STREAM_RUN_PREFIX,
  DEEP_RESEARCH_TOKENS_PER_WORD,
  DEEP_RESEARCH_WRITER_LOCK_PREFIX,
} from '../constants/deep-research.constants';
import { DeepResearchMessageState } from '../enums/deep-research-state.enum';
import type { Prisma } from '../../../generated/prisma';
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
  DeepResearchModelCall,
  DeepResearchSectionPlan,
  DeepResearchWrittenPart,
  PackedPlan,
} from '../types/deep-research.types';
import type {
  DeepResearchReportResult,
  DeepResearchRewriteTarget,
  DeepResearchSourcesReady,
  WriterExtras,
  WriterLoop,
  WriterModel,
  WriterNumbers,
} from '../types/deep-research-writer.types';
import { cleanCitations } from '../utilities/deep-research-citations.utility';
import {
  continuationNote,
  firstModelOf,
  remainingSectionPlans,
} from '../utilities/deep-research-continuation.utility';
import { isLimitRefusal } from '../utilities/deep-research-limit.utility';
import {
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
import { assembleReport, countWords } from '../utilities/deep-research-report.utility';
import {
  DeepResearchModelCallError,
  DeepResearchModelRunnerManager,
} from './deep-research-model-runner.manager';

/**
 * The report writer of a Deep research job (plan S08, CONTRACTS.md section 5): the consumer of
 * `research.deep_job.sources_ready`. It writes section by section with the model stored on the job, through the token
 * chokepoint (`DeepResearchModelRunnerManager`), so the report counts against the user's daily and monthly limits.
 *
 * Safe to run twice and on any replica: a Redis lock holds the right to write, a "done" marker makes a redelivered
 * event a no-op, and a message already in a final state is only re-sent to research-service, never re-written.
 * Nothing here records usage: the chokepoint does.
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
  ) {}

  async handle(payload: DeepResearchSourcesReady): Promise<DeepResearchWriterOutcome> {
    const numbers = this.numbers();
    if (await this.isDone(payload.jobId)) {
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
    payload: DeepResearchSourcesReady,
    token: string,
    numbers: WriterNumbers,
  ): Promise<DeepResearchWriterOutcome> {
    const evidence = await this.client.readEvidence(
      payload.jobId,
      payload.ownerId,
      numbers.timeoutMs,
    );
    if (evidence === null) {
      // Not this user's job, cancelled, deleted or not ready: nothing to write and nothing to spend.
      this.logger.warn(`run: no evidence for job ${payload.jobId}; nothing is written`);
      return DeepResearchWriterOutcome.JOB_GONE;
    }
    let messageId = evidence.assistantMessageId ?? payload.assistantMessageId;
    if (messageId !== null) {
      const target = await this.checkTarget(messageId, payload);
      if (target === DeepResearchTargetCheck.FOREIGN) {
        return DeepResearchWriterOutcome.REFUSED_FOREIGN;
      }
      if (target === DeepResearchTargetCheck.GONE) {
        // A deleted chat is no reason to fail: the job also lives on the Deep research page, so the report is written
        // and written back without a message. Only a deleted account (no evidence for the owner) stops it.
        messageId = null;
      } else if (target !== null && payload.rewrite !== true) {
        // Already written: only the write-back is repeated.
        return this.resend(payload, target.content, target.state, numbers);
      }
    }
    return this.write({ payload, evidence, messageId, token, numbers });
  }

  /**
   * Regenerate on a finished report: writes it again from the same job's evidence, with the job's model, as ordinary
   * token spend through the chokepoint. No new job, no write-back. The old report comes back if the rewrite fails.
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
    if (!evidence?.model) {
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
    await this.messages.updateAssistantContent(input.message.id, {
      content: DEEP_RESEARCH_PLACEHOLDER_TEXT,
      metadata: deepResearchMetadata({
        jobId: meta.jobId,
        state: DeepResearchMessageState.WRITING,
      }),
    });
    void this.runRewrite({ payload, evidence, token, numbers, previous: input.message });
    return DeepResearchRewriteResult.STARTED;
  }

  private async runRewrite(input: {
    payload: DeepResearchSourcesReady;
    evidence: DeepResearchEvidence;
    token: string;
    numbers: WriterNumbers;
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
          metadata: previous.metadata as Prisma.InputJsonValue,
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

  /** Null = a fresh placeholder to fill; an object = the message already holds a final report. */
  private async checkTarget(
    messageId: string,
    payload: DeepResearchSourcesReady,
  ): Promise<
    DeepResearchTargetCheck | { content: string; state: DeepResearchMessageState } | null
  > {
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
    return isFinalState(meta.state) ? { content: message.content, state: meta.state } : null;
  }

  private async resend(
    payload: DeepResearchSourcesReady,
    content: string,
    state: DeepResearchMessageState,
    numbers: WriterNumbers,
  ): Promise<DeepResearchWriterOutcome> {
    const failed = state === DeepResearchMessageState.FAILED;
    await this.report(
      payload,
      failed
        ? { outcome: DeepResearchReportOutcome.FAILED }
        : {
            outcome: DeepResearchReportOutcome.WRITTEN,
            markdown: content,
            wordCount: countWords(content),
            partial: state === DeepResearchMessageState.PARTIAL,
          },
      numbers,
    );
    return failed ? DeepResearchWriterOutcome.FAILED : DeepResearchWriterOutcome.WRITTEN;
  }

  private async write(input: {
    payload: DeepResearchSourcesReady;
    evidence: DeepResearchEvidence;
    messageId: string | null;
    token: string;
    numbers: WriterNumbers;
  }): Promise<DeepResearchWriterOutcome> {
    const { payload, evidence } = input;
    if (evidence.model === null) {
      await this.finish({ ...input, parts: [], end: DeepResearchLoopEnd.FAILED, model: null });
      return DeepResearchWriterOutcome.FAILED;
    }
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
      let loop = await this.sections({ ...input, model, signal: controller.signal });
      if (lock.lost) {
        return DeepResearchWriterOutcome.BUSY;
      }
      if (loop.end === DeepResearchLoopEnd.FAILED) {
        // The chosen model could not write a section: the fallback model continues from that section (finished ones stay).
        const next = await this.fallbackModel.resolve(payload.ownerId, evidence.model);
        if (next !== null) {
          // Only the section that failed and the ones after it are written again; finished sections stay.
          model = { ...next, usedFallback: true, first: evidence.model };
          loop = await this.sections({
            ...input,
            model,
            signal: controller.signal,
            resume: { parts: loop.parts, plans: loop.plans },
          });
        }
      }
      if (lock.lost) {
        return DeepResearchWriterOutcome.BUSY;
      }
      return await this.finish({
        ...input,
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
      controller.abort();
    }
  }

  /** Sections, then the closing parts. Never throws for a model failure: it says how it ended. */
  private async sections(input: {
    payload: DeepResearchSourcesReady;
    evidence: DeepResearchEvidence;
    messageId: string | null;
    token: string;
    numbers: WriterNumbers;
    model: WriterModel;
    signal: AbortSignal;
    resume?: { parts: readonly DeepResearchWrittenPart[]; plans: readonly PackedPlan[] };
  }): Promise<WriterLoop> {
    const { payload, evidence, numbers, model, signal } = input;
    const call = this.runner.forRun(payload.ownerId, signal);
    const window = await this.windowFor(model, numbers);
    const packed = this.planFor(evidence, input.resume, window.budget, numbers);
    const system = reportSystemPrompt(evidence.language);
    const known = new Set(evidence.sources.map((source) => source.index));
    const words = this.sectionWords(numbers, packed.length, window.output);
    const finished = input.resume?.parts ?? [];
    const parts: DeepResearchWrittenPart[] = [...finished];
    const retries = numbers.retries;
    const continuation =
      finished.length === 0 ? undefined : continuationNote(packed, finished, numbers.excerptChars);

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
        sectionPrompt({
          topic: evidence.topic,
          focus: evidence.focus,
          question: plan.question,
          sectionTitle: plan.title,
          words,
          evidence: plan.packed.fenced,
          leftOut: plan.packed.leftOut,
          ...(continuation === undefined ? {} : { continuation }),
        }),
        window.output,
        retries,
      );
      if (typeof written === 'string') {
        return { parts, end: written, plans: packed };
      }
      parts.push({ title: plan.title, markdown: cleanCitations(written.content, known).text });
      await this.progress(input, parts, packed.length, position + 1 < packed.length);
    }
    return {
      ...(await this.closing(input, parts, call, system, known, window.output)),
      plans: packed,
    };
  }

  /** Disagreements, what could not be verified, summary: each reads the written sections, never the sources. */
  private async closing(
    input: {
      payload: DeepResearchSourcesReady;
      evidence: DeepResearchEvidence;
      numbers: WriterNumbers;
      model: WriterModel;
    },
    parts: DeepResearchWrittenPart[],
    call: DeepResearchModelCall,
    system: string,
    known: ReadonlySet<number>,
    outputTokens: number,
  ): Promise<Omit<WriterLoop, 'plans'>> {
    const { evidence, numbers, model } = input;
    const sections = parts.map((part) => `## ${part.title}\n${part.markdown}`).join('\n\n');
    const share = Math.max(100, Math.floor(numbers.reportWords / 10));
    const notes = [
      `${String(evidence.coverage.pagesNotOpened)} pages could not be opened.`,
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

  private async writeWithRetries(
    call: DeepResearchModelCall,
    model: WriterModel,
    system: string,
    prompt: string,
    outputTokens: number,
    retries: number,
  ): Promise<{ content: string } | DeepResearchLoopEnd> {
    for (let attempt = 0; attempt <= retries; attempt += 1) {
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
    },
    parts: readonly DeepResearchWrittenPart[],
    total: number,
    _more: boolean,
  ): Promise<void> {
    const { messageId, model, payload } = input;
    if (messageId === null) {
      return;
    }
    const content = parts.map((part) => `## ${part.title}\n\n${part.markdown}`).join('\n\n');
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
      }),
    });
    const last = parts.at(-1);
    if (stored && payload.threadId !== null && last !== undefined) {
      this.streams.emitContentDelta(payload.threadId, {
        provider: model.provider,
        model: model.model,
        streamRunId: `${DEEP_RESEARCH_STREAM_RUN_PREFIX}${payload.jobId}`,
        messageId,
        delta: `## ${last.title}\n\n${last.markdown}\n\n`,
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
    parts: DeepResearchWrittenPart[];
    end: DeepResearchLoopEnd;
    model: WriterModel | null;
    extras?: WriterExtras;
  }): Promise<DeepResearchWriterOutcome> {
    const { payload, evidence, messageId, numbers, parts, end, model } = input;
    if (end === DeepResearchLoopEnd.LOST_LOCK) {
      // Another replica took the job over; it owns the write-back.
      return DeepResearchWriterOutcome.BUSY;
    }
    const usable = parts.length > 0 && model !== null && end !== DeepResearchLoopEnd.FAILED;
    if (!usable) {
      if (payload.rewrite !== true) {
        await this.failMessage(messageId, payload.jobId, model);
      }
      await this.report(payload, { outcome: DeepResearchReportOutcome.FAILED }, numbers);
      return DeepResearchWriterOutcome.FAILED;
    }
    const extras: WriterExtras = input.extras ?? new Map();
    const summary = extras.get(DeepResearchClosingPart.SUMMARY) ?? null;
    const partial = end !== DeepResearchLoopEnd.COMPLETE || summary === null;
    const markdown = assembleReport({
      summary,
      sections: parts,
      disagreements: extras.get(DeepResearchClosingPart.DISAGREEMENTS) ?? null,
      unverified: extras.get(DeepResearchClosingPart.UNVERIFIED) ?? null,
      evidence,
      partialNote: partial ? DEEP_RESEARCH_PARTIAL_NOTE : null,
    });
    const wordCount = countWords(markdown);
    await this.storeFinal(messageId, payload, model, markdown, wordCount, partial, end);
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

  private async storeFinal(
    messageId: string | null,
    payload: DeepResearchSourcesReady,
    model: WriterModel,
    markdown: string,
    wordCount: number,
    partial: boolean,
    end: DeepResearchLoopEnd,
  ): Promise<void> {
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
  ): Promise<void> {
    if (messageId === null) {
      return;
    }
    await this.messages.updateAssistantContent(messageId, {
      content: DEEP_RESEARCH_FAILED_TEXT,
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
    await this.client.writeBack(payload.jobId, payload.ownerId, result, numbers.timeoutMs);
    await this.redis
      .getClient()
      .set(
        `${DEEP_RESEARCH_DONE_PREFIX}${payload.jobId}`,
        '1',
        'EX',
        Math.ceil(numbers.doneTtlMs / 1000),
      );
  }

  private async windowFor(
    model: WriterModel,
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
      ...this.pack(remainingSectionPlans(evidence, kept, ' (continued)'), budget, numbers),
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
      ' (continued)',
    );
  }

  private sectionWords(numbers: WriterNumbers, sections: number, outputTokens: number): number {
    const share = Math.floor((numbers.reportWords * 0.75) / Math.max(1, sections));
    const fits = Math.floor((outputTokens * 0.9) / DEEP_RESEARCH_TOKENS_PER_WORD);
    return Math.max(100, Math.min(share, fits));
  }

  private numbers(): WriterNumbers {
    const s = chatSettingsRegistry.settings;
    return {
      reportWords: readChatSetting(this.settings, s.deepResearchReportWords),
      sectionOutputTokens: readChatSetting(this.settings, s.deepResearchSectionOutputTokens),
      windowPercent: readChatSetting(this.settings, s.deepResearchEvidenceWindowPercent),
      retries: readChatSetting(this.settings, s.deepResearchSectionRetries),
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
