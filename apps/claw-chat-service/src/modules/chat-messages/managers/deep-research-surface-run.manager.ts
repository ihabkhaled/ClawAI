import { randomUUID } from 'node:crypto';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import { type DeepResearchEvidence, DeepResearchReportOutcome } from '@claw/shared-types';

import { RedisService } from '../../../infrastructure/redis/redis.service';
import { ChatThreadsRepository } from '../../chat-threads/repositories/chat-threads.repository';
import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import { DeepResearchClient } from '../clients/deep-research.client';
import { ModelContextWindowClient } from '../clients/model-context-window.client';
import {
  DEEP_RESEARCH_LOCK_ACQUIRE_LUA,
  DEEP_RESEARCH_LOCK_RELEASE_LUA,
  DEEP_RESEARCH_SOURCES_ONLY_REASON,
} from '../constants/deep-research.constants';
import {
  DEEP_RESEARCH_SURFACE_DONE_PREFIX,
  DEEP_RESEARCH_SURFACE_LOCK_PREFIX,
} from '../constants/deep-research-surface.constants';
import { reportTextFor } from '../constants/deep-research-sources-only-text.constants';
import { DeepResearchMessageState } from '../enums/deep-research-state.enum';
import {
  DeepResearchSurfaceOutcome,
  DeepResearchSurfaceRerunResult,
} from '../enums/deep-research-surface-kind.enum';
import { ChatMessagesRepository } from '../repositories/chat-messages.repository';
import { ChatStreamService } from '../services/chat-stream.service';
import type { DeepResearchSourcesReady } from '../types/deep-research-writer.types';
import type {
  DeepResearchSurfaceAccepted,
  DeepResearchSurfaceBudget,
  DeepResearchSurfaceCard,
  DeepResearchSurfaceRequest,
  DeepResearchSurfaceRerunInput,
  DeepResearchSurfaceRunner,
  DeepResearchSurfaceScope,
  DeepResearchSurfaceSend,
} from '../types/deep-research-surface.types';
import {
  deepResearchMetadata,
  isFinalState,
  readDeepResearchMeta,
} from '../utilities/deep-research-metadata.utility';
import { assembleReport, countWords } from '../utilities/deep-research-report.utility';
import { deepResearchEnrichResult } from '../utilities/deep-research-surface-evidence.utility';
import {
  readSurfaceMarker,
  readSurfacePlan,
} from '../utilities/deep-research-surface-metadata.utility';
import { needsFundingGrant } from '../utilities/deep-research-funding.utility';
import { runWithTurnEffort, storedEffortOf } from '../utilities/turn-effort.utility';
import { runWithDeepResearchSources } from '../utilities/deep-research-surface-scope.utility';
import { requestPicks, surfaceSpec } from '../utilities/deep-research-surface-spec.utility';
import type { ChatMessage } from '../../../generated/prisma';
import { DeepResearchSurfaceStartManager } from './deep-research-surface-start.manager';

/**
 * The second half of Deep research on a surface (ADR-307, rule 59): the job's sources are ready, so the surface does
 * what it always does (Compare asks every lane and the judge picks, Consensus merges, Escalation climbs, a lab runs its
 * flow), with the job's sources as the research it is given. ONE job, whatever the number of models; every model is
 * given the same sources and writes its own answer. The surface's own entry point is called again, so every gate (plan,
 * model, quota, lab limits) applies once more and the answers are stored and billed by the code that always stores and
 * bills them. Nothing here calls a model or spends a token.
 *
 * Safe on any replica and on a redelivered event: a Redis lock holds the right to run, a "ran" marker makes a later
 * event a no-op, and a card already in a final state is only re-sent to research-service.
 */
@Injectable()
export class DeepResearchSurfaceRunManager {
  private readonly logger = new Logger(DeepResearchSurfaceRunManager.name);
  private runner: DeepResearchSurfaceRunner | undefined;

  constructor(
    private readonly client: DeepResearchClient,
    private readonly messages: ChatMessagesRepository,
    private readonly threads: ChatThreadsRepository,
    private readonly redis: RedisService,
    private readonly streams: ChatStreamService,
    private readonly contextWindow: ModelContextWindowClient,
    private readonly starter: DeepResearchSurfaceStartManager,
    @Optional() private readonly settings?: CachedSettingsReader,
  ) {}

  /** The first half: ONE job for the send (see `DeepResearchSurfaceStartManager`). */
  start(send: DeepResearchSurfaceSend): Promise<DeepResearchSurfaceAccepted> {
    return this.starter.start(send);
  }

  /** The chat service hands over the way to run a surface from its validated request. */
  registerRunner(runner: DeepResearchSurfaceRunner): void {
    this.runner = runner;
  }

  /** `research.deep_job.sources_ready`: NOT_A_SURFACE means the card is normal chat's and the report writer takes it. */
  async handle(payload: DeepResearchSourcesReady): Promise<DeepResearchSurfaceOutcome> {
    const found = await this.cardOf(payload);
    if (found === null) {
      return DeepResearchSurfaceOutcome.NOT_A_SURFACE;
    }
    if (await this.isDone(found.jobId)) {
      return DeepResearchSurfaceOutcome.ALREADY_DONE;
    }
    const token = randomUUID();
    if (!(await this.acquire(found.jobId, token))) {
      return DeepResearchSurfaceOutcome.BUSY;
    }
    try {
      return await this.runFirst(payload, found);
    } finally {
      await this.release(found.jobId, token);
    }
  }

  /**
   * Regenerate on an answer of a surface run: the same surface again from the same job's sources, no new job. Errors of
   * the surface's own gates (plan, quota, model) reach the caller as they would on a new send.
   */
  async rerun(input: DeepResearchSurfaceRerunInput): Promise<DeepResearchSurfaceRerunResult> {
    const marker = readSurfaceMarker(input.userMessage.metadata);
    if (marker === null) {
      return DeepResearchSurfaceRerunResult.NOT_A_SURFACE;
    }
    const card = await this.messages.findById(marker.cardId);
    const found =
      card === null || card.threadId !== input.userMessage.threadId
        ? null
        : await this.describe(card, input.userId);
    if (found === null) {
      return DeepResearchSurfaceRerunResult.SOURCES_GONE;
    }
    if (!isFinalState(found.state) || found.state === DeepResearchMessageState.FAILED) {
      return DeepResearchSurfaceRerunResult.BUSY;
    }
    const token = randomUUID();
    if (!(await this.acquire(found.jobId, token))) {
      return DeepResearchSurfaceRerunResult.BUSY;
    }
    try {
      const prepared = await this.prepare(input.userId, found);
      if (prepared === null) {
        return DeepResearchSurfaceRerunResult.SOURCES_GONE;
      }
      await this.run(input.userId, found, prepared, { rerun: true });
      return DeepResearchSurfaceRerunResult.STARTED;
    } finally {
      await this.release(found.jobId, token);
    }
  }

  private async runFirst(
    payload: DeepResearchSourcesReady,
    found: DeepResearchSurfaceCard,
  ): Promise<DeepResearchSurfaceOutcome> {
    if (isFinalState(found.state)) {
      // The run happened, only its write-back did not: say it again and stop.
      await this.settleFromCard(payload, found);
      return DeepResearchSurfaceOutcome.ALREADY_DONE;
    }
    const prepared = await this.prepare(payload.ownerId, found);
    if (prepared === null) {
      return DeepResearchSurfaceOutcome.JOB_GONE;
    }
    if (prepared.evidence.sources.length === 0) {
      await this.finish(payload, found, prepared.evidence, DeepResearchSurfaceOutcome.NO_SOURCES);
      return DeepResearchSurfaceOutcome.NO_SOURCES;
    }
    let outcome = DeepResearchSurfaceOutcome.STARTED;
    // A card already WRITING means an earlier attempt started the surface and did not finish its bookkeeping: the
    // answers are never asked for twice (the user can run it again from the card), only the card and the job are closed.
    const resumed = found.state === DeepResearchMessageState.WRITING;
    try {
      if (!resumed) {
        await this.setState(found, DeepResearchMessageState.WRITING, null);
        await this.run(payload.ownerId, found, prepared, { rerun: false });
      }
    } catch (error: unknown) {
      // A gate said no (the plan changed, a quota is spent): the sources are kept, the card says why nothing answered.
      this.logger.warn(
        `runFirst: job ${found.jobId} - the surface was refused - ${error instanceof Error ? error.message : 'error'}`,
      );
      outcome = DeepResearchSurfaceOutcome.RUN_REFUSED;
    }
    await this.finish(payload, found, prepared.evidence, outcome);
    return outcome;
  }

  /** The job's evidence, the validated request and the sources packed once for every model of the run. */
  private async prepare(
    userId: string,
    found: DeepResearchSurfaceCard,
  ): Promise<{
    evidence: DeepResearchEvidence;
    request: DeepResearchSurfaceRequest;
    sources: DeepResearchSurfaceScope['sources'];
  } | null> {
    const timeoutMs = readChatSetting(
      this.settings,
      chatSettingsRegistry.settings.deepResearchStartTimeoutMs,
    );
    const evidence = await this.client.readEvidence(found.jobId, userId, timeoutMs);
    const user = await this.messages.findById(found.plan.userMessageId);
    if (evidence === null || user === null) {
      return null;
    }
    if (needsFundingGrant(evidence)) {
      this.logger.error(`prepare: job ${found.jobId} has no funding grant; no model is called`);
      return null;
    }
    const parsed = surfaceSpec(found.plan.kind).schema.safeParse({
      ...found.plan.request,
      content: user.content,
    });
    if (!parsed.success) {
      this.logger.warn(`prepare: the stored request of job ${found.jobId} no longer validates`);
      return null;
    }
    const request = parsed.data as DeepResearchSurfaceRequest;
    const result = deepResearchEnrichResult(evidence, await this.budgetFor(request));
    return { evidence, request, sources: { jobId: found.jobId, result } };
  }

  /** One evidence budget for the whole run: the smallest window among the models it names. */
  private async budgetFor(request: DeepResearchSurfaceRequest): Promise<DeepResearchSurfaceBudget> {
    const s = chatSettingsRegistry.settings;
    const assumed = readChatSetting(this.settings, s.deepResearchWarnSmallContextTokens);
    const windows = await Promise.all(
      requestPicks(request).map((pick) =>
        this.contextWindow.findContextWindowTokens(pick.provider, pick.model),
      ),
    );
    const known = windows.filter((window): window is number => window !== null);
    // A model whose window is not known counts as the "small" threshold: fewer sources, never an overflow.
    const unknown = windows.length === 0 || known.length < windows.length;
    return {
      contextWindowTokens: Math.min(...known, ...(unknown ? [assumed] : [])),
      outputTokens: readChatSetting(this.settings, s.deepResearchSectionOutputTokens),
      windowPercent: readChatSetting(this.settings, s.deepResearchEvidenceWindowPercent),
      maxSources: readChatSetting(this.settings, s.deepResearchMaxSourcesPerSection),
      excerptChars: readChatSetting(this.settings, s.deepResearchExcerptChars),
    };
  }

  /** Calls the surface's own entry point under the run's scope. */
  private async run(
    userId: string,
    found: DeepResearchSurfaceCard,
    prepared: {
      request: DeepResearchSurfaceRequest;
      sources: DeepResearchSurfaceScope['sources'];
    },
    mode: { rerun: boolean },
  ): Promise<void> {
    const runner = this.runner;
    if (runner === undefined) {
      throw new Error('no surface runner is registered');
    }
    const scope: DeepResearchSurfaceScope = {
      sources: prepared.sources,
      marker: { kind: found.plan.kind, cardId: found.card.id },
      ...(mode.rerun ? {} : { adoptUserMessageId: found.plan.userMessageId }),
      rerun: mode.rerun,
      consumed: false,
    };
    const user = await this.messages.findById(found.plan.userMessageId);
    await runWithTurnEffort(storedEffortOf(user?.metadata), () =>
      runWithDeepResearchSources(scope, () => runner(found.plan.kind, userId, prepared.request)),
    );
  }

  /** The card's last word, the write-back to research-service, and the marker that this job ran. */
  private async finish(
    payload: DeepResearchSourcesReady,
    found: DeepResearchSurfaceCard,
    evidence: DeepResearchEvidence,
    outcome: DeepResearchSurfaceOutcome,
  ): Promise<void> {
    const sourcesList = assembleReport({
      summary: null,
      sections: [],
      disagreements: null,
      unverified: null,
      evidence,
      partialNote: null,
    });
    const none = outcome === DeepResearchSurfaceOutcome.NO_SOURCES;
    const refused = outcome === DeepResearchSurfaceOutcome.RUN_REFUSED;
    const words = reportTextFor(evidence.language);
    const markdown = none
      ? words.cardNoSources
      : `${refused ? words.cardRunRefused : words.cardIntro}\n\n${sourcesList}`;
    const state = this.cardStateOf(outcome);
    const partialReason = refused ? DEEP_RESEARCH_SOURCES_ONLY_REASON : undefined;
    await this.setState(found, state, markdown, partialReason);
    await this.writeBack(payload, found, state, markdown, partialReason);
  }

  /** No sources fails the card, a refused run leaves it partial, anything else is written. */
  private cardStateOf(outcome: DeepResearchSurfaceOutcome): DeepResearchMessageState {
    if (outcome === DeepResearchSurfaceOutcome.NO_SOURCES) {
      return DeepResearchMessageState.FAILED;
    }
    return outcome === DeepResearchSurfaceOutcome.RUN_REFUSED
      ? DeepResearchMessageState.PARTIAL
      : DeepResearchMessageState.WRITTEN;
  }

  /** Writes the card's last word to research-service (a 5xx throws, so the event is redelivered) and marks the job done. */
  private async writeBack(
    payload: DeepResearchSourcesReady,
    found: DeepResearchSurfaceCard,
    state: DeepResearchMessageState,
    markdown: string,
    partialReason: string | undefined,
  ): Promise<void> {
    const timeoutMs = readChatSetting(
      this.settings,
      chatSettingsRegistry.settings.deepResearchStartTimeoutMs,
    );
    // A card that only kept the sources (no model was asked) is no result: the job is told FAILED, so its count and its
    // price go back exactly like a job with no report. A card with a real result is a written report and counts.
    const failed =
      state === DeepResearchMessageState.FAILED ||
      partialReason === DEEP_RESEARCH_SOURCES_ONLY_REASON;
    await this.client.writeBack(
      found.jobId,
      payload.ownerId,
      failed
        ? { outcome: DeepResearchReportOutcome.FAILED }
        : {
            outcome: DeepResearchReportOutcome.WRITTEN,
            markdown,
            ...(found.provider === undefined ? {} : { provider: found.provider }),
            ...(found.model === undefined ? {} : { model: found.model }),
            wordCount: countWords(markdown),
            partial: state === DeepResearchMessageState.PARTIAL,
          },
      timeoutMs,
    );
    await this.redis
      .getClient()
      .set(
        `${DEEP_RESEARCH_SURFACE_DONE_PREFIX}${found.jobId}`,
        '1',
        'EX',
        Math.ceil(
          readChatSetting(
            this.settings,
            chatSettingsRegistry.settings.deepResearchDoneMarkerTtlMs,
          ) / 1000,
        ),
      );
  }

  private async settleFromCard(
    payload: DeepResearchSourcesReady,
    found: DeepResearchSurfaceCard,
  ): Promise<void> {
    await this.writeBack(payload, found, found.state, found.card.content, found.partialReason);
  }

  /** Stores the card's state (and its text, when given) and tells the chat to reload. */
  private async setState(
    found: DeepResearchSurfaceCard,
    state: DeepResearchMessageState,
    markdown: string | null,
    partialReason?: string,
  ): Promise<void> {
    const stored = await this.messages.updateAssistantContent(found.card.id, {
      content: markdown ?? found.card.content,
      ...(found.provider === undefined ? {} : { provider: found.provider }),
      ...(found.model === undefined ? {} : { model: found.model }),
      metadata: deepResearchMetadata({
        jobId: found.jobId,
        state,
        ...(partialReason === undefined ? {} : { partialReason }),
        ...(found.provider === undefined ? {} : { provider: found.provider }),
        ...(found.model === undefined ? {} : { model: found.model }),
        ...(markdown === null ? {} : { wordCount: countWords(markdown) }),
        surface: found.plan,
      }),
    });
    if (stored) {
      this.streams.emitCompletion(found.card.threadId, found.provider ?? '', found.model ?? '');
    }
  }

  /** The surface card this event is for, or null when it is not one (the page's job, normal chat's card, a foreign id). */
  private async cardOf(payload: DeepResearchSourcesReady): Promise<DeepResearchSurfaceCard | null> {
    if (payload.assistantMessageId === null) {
      return null;
    }
    const card = await this.messages.findById(payload.assistantMessageId);
    const found = card === null ? null : await this.describe(card, payload.ownerId);
    return found === null || found.jobId !== payload.jobId ? null : found;
  }

  /** The card as a surface card of this owner's chat, or null. */
  private async describe(
    card: ChatMessage,
    userId: string,
  ): Promise<DeepResearchSurfaceCard | null> {
    const meta = readDeepResearchMeta(card.metadata);
    const plan = meta === null ? null : readSurfacePlan(meta);
    if (meta === null || plan === null) {
      return null;
    }
    const thread = await this.threads.findById(card.threadId);
    if (thread === null || thread.userId !== userId) {
      return null;
    }
    return {
      card,
      jobId: meta.jobId,
      state: meta.state,
      partialReason: meta.partialReason,
      plan,
      provider: meta.provider ?? card.provider ?? undefined,
      model: meta.model ?? card.model ?? undefined,
    };
  }

  private async isDone(jobId: string): Promise<boolean> {
    return (
      (await this.redis.getClient().get(`${DEEP_RESEARCH_SURFACE_DONE_PREFIX}${jobId}`)) !== null
    );
  }

  private async acquire(jobId: string, token: string): Promise<boolean> {
    const taken = await this.redis
      .getClient()
      .eval(
        DEEP_RESEARCH_LOCK_ACQUIRE_LUA,
        1,
        `${DEEP_RESEARCH_SURFACE_LOCK_PREFIX}${jobId}`,
        token,
        String(
          readChatSetting(this.settings, chatSettingsRegistry.settings.deepResearchWriterLockTtlMs),
        ),
      );
    return Number(taken) === 1;
  }

  private async release(jobId: string, token: string): Promise<void> {
    await this.redis
      .getClient()
      .eval(
        DEEP_RESEARCH_LOCK_RELEASE_LUA,
        1,
        `${DEEP_RESEARCH_SURFACE_LOCK_PREFIX}${jobId}`,
        token,
      )
      .catch((error: unknown) =>
        this.logger.warn(`release: lock of job ${jobId} not released - ${String(error)}`),
      );
  }
}
