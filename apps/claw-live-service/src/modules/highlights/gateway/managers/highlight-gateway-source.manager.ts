import { Inject, Injectable, Logger } from '@nestjs/common';
import { HighlightErrorCode } from '@claw/shared-types';

import {
  HIGHLIGHT_STT_MAX_WAV_BYTES,
  HIGHLIGHT_STT_MIN_CHUNK_MS,
  HIGHLIGHT_STT_REQUEST_PREFIX,
} from '../../analysis/constants/highlight-analysis.constants';
import { HighlightTranscriptionClient } from '../../analysis/clients/highlight-transcription.client';
import { HighlightAnalysisRepository } from '../../analysis/repositories/highlight-analysis.repository';
import { toHighlightOutcomeCostRows } from '../../analysis/utilities/highlight-transcribe-result.utility';
import {
  highlightPieceSeq,
  maxHighlightPieces,
} from '../../analysis/utilities/highlight-speech-piece.utility';
import {
  highlightClipSpeechRequestId,
  maxHighlightClipPieces,
  toHighlightClipCostRows,
} from '../../analysis/utilities/highlight-clip-speech-plan.utility';
import type {
  HighlightSpeechHints,
  HighlightTranscriptionOutcome,
} from '../../analysis/types/highlight-analysis.types';
import { HIGHLIGHT_DEFAULT_SEARCHES_PER_JOB } from '../../contracts/constants/highlight-policy.constants';
import {
  HIGHLIGHT_PLATFORM_CHARGE_PORT,
  HIGHLIGHT_POLICY_PORT,
  HIGHLIGHT_RESEARCH_PORT,
} from '../../contracts/constants/highlight-tokens.constants';
import { HighlightChargeOutcomeKind } from '../../contracts/enums/highlight-charge-outcome-kind.enum';
import { HighlightPlatformChargeCategory } from '../../contracts/enums/highlight-platform-charge-category.enum';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightPlatformChargePort } from '../../contracts/ports/highlight-platform-charge.port';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import type { ResearchPort } from '../../contracts/ports/highlight-research.port';
import { HighlightPlatformBudgetService } from '../../models/services/highlight-platform-budget.service';
import { HighlightTranscriptionOutcomeKind } from '../../analysis/enums/highlight-transcription-outcome-kind.enum';
import type { HighlightResearchNoteInput } from '../../contracts/types/highlight-research.types';
import { HIGHLIGHT_GATEWAY_SPEECH_ATTEMPTS_PER_PIECE } from '../constants/highlight-gateway.constants';
import {
  HIGHLIGHT_GATEWAY_CLIP_SPEECH_COUNTER,
  HIGHLIGHT_GATEWAY_SEARCH_COUNTER,
  HIGHLIGHT_GATEWAY_SPEECH_COUNTER,
  HIGHLIGHT_GATEWAY_WAV_FORMAT,
  HIGHLIGHT_GATEWAY_WAV_HEADER_BYTES,
  HIGHLIGHT_GATEWAY_WAV_RIFF,
} from '../constants/highlight-gateway-source.constants';
import { HighlightGatewayCounterService } from '../services/highlight-gateway-counter.service';
import type {
  HighlightGatewayResearch,
  HighlightGatewaySpeech,
  HighlightReplyDelivery,
} from '../types/highlight-gateway.types';
import { HighlightSpeechChain } from '../enums/highlight-speech-chain.enum';
import { highlightScopeRefusal } from '../utilities/highlight-gateway-refusal.utility';
import {
  highlightSpeechBriefLanguage,
  highlightSpeechHints,
  highlightSpeechTermsOfJob,
} from '../utilities/highlight-speech-hints.utility';
import { HighlightGatewayRepository } from '../repositories/highlight-gateway.repository';
import type { HighlightGatewayJob } from '../types/highlight-gateway-record.types';
import { HighlightGatewayLeaseManager } from './highlight-gateway-lease.manager';

/**
 * Web search and speech-to-text for a running job. Both are platform-paid, so each job has a count
 * ceiling, and speech also stops at the job's daily cap (Free or not); the search client sanitizes
 * the query again, and the speech route forwards only a WAV chunk under a request id the API builds.
 * A search has no known cost, so it counts against no cap.
 */
@Injectable()
export class HighlightGatewaySourceManager {
  private readonly logger = new Logger(HighlightGatewaySourceManager.name);

  constructor(
    private readonly leases: HighlightGatewayLeaseManager,
    private readonly counter: HighlightGatewayCounterService,
    private readonly transcription: HighlightTranscriptionClient,
    private readonly budget: HighlightPlatformBudgetService,
    private readonly speechCosts: HighlightAnalysisRepository,
    @Inject(HIGHLIGHT_RESEARCH_PORT) private readonly research: ResearchPort,
    @Inject(HIGHLIGHT_POLICY_PORT) private readonly policy: HighlightPolicyPort,
    private readonly repository: HighlightGatewayRepository,
    @Inject(HIGHLIGHT_PLATFORM_CHARGE_PORT) private readonly charges: HighlightPlatformChargePort,
  ) {}

  async search(
    body: HighlightGatewayResearch,
    signal: AbortSignal,
  ): Promise<{ notes: HighlightResearchNoteInput[] }> {
    const job = await this.leases.runningJob(body.lease);
    const { config } = await this.policy.active();
    const isAllowed = await this.counter.admit(
      HIGHLIGHT_GATEWAY_SEARCH_COUNTER,
      job.id,
      config.maxSearchesPerJob ?? HIGHLIGHT_DEFAULT_SEARCHES_PER_JOB,
    );
    if (!isAllowed) {
      this.logger.error(`the job used its search ceiling jobId=${job.id}`);
      return { notes: [] };
    }
    const notes = await this.research.search({
      query: body.query,
      userId: job.userId,
      jobId: job.id,
      language: body.language,
      signal,
    });
    return { notes };
  }

  /** Speech of the whole video (TRANSCRIBE): the pinned policy's `speech` chain is preferred. */
  transcribe(
    body: HighlightGatewaySpeech,
    delivery: HighlightReplyDelivery,
  ): Promise<HighlightTranscriptionOutcome> {
    return this.hear(body, delivery, HighlightSpeechChain.SPEECH);
  }

  /**
   * Speech of one chosen clip, for its captions: the same path and the same limits, preferring the
   * policy's `speechClip` chain. The body carries a clip marker; `seq` is the piece's number in that
   * clip. The clip must be one of this running job's, the piece number is bounded by what the clip's
   * own length can make, and the calls of one clip are counted apart from the whole video's.
   */
  transcribeClip(
    body: HighlightGatewaySpeech,
    delivery: HighlightReplyDelivery,
  ): Promise<HighlightTranscriptionOutcome> {
    return this.hear(body, delivery, HighlightSpeechChain.SPEECH_CLIP);
  }

  private async hear(
    body: HighlightGatewaySpeech,
    delivery: HighlightReplyDelivery,
    chain: HighlightSpeechChain,
  ): Promise<HighlightTranscriptionOutcome> {
    const job = await this.leases.runningJob(body.lease);
    const clipId = body.clip?.clipId;
    if ((chain === HighlightSpeechChain.SPEECH_CLIP) !== (clipId !== undefined)) {
      throw highlightScopeRefusal('a clip marker and the clip chain go together');
    }
    const limit = await this.limitOf(job, body.seq, clipId);
    const wav = Buffer.from(body.audioBase64, 'base64');
    if (!this.isWav(wav)) throw highlightScopeRefusal('not a WAV chunk');
    const isAllowed = await this.counter.admit(limit.counter, job.id, limit.ceiling);
    if (!isAllowed) throw highlightScopeRefusal('the job used its speech ceiling');
    // Its cost is recorded after the call, so this is a check, not a reservation: calls already
    // in flight may pass the cap by their own cost.
    if (await this.budget.isSpent(this.budget.bucketOf(job.planSlug))) {
      this.logger.error(`the daily budget is spent, no speech call jobId=${job.id}`);
      return { kind: HighlightTranscriptionOutcomeKind.TRANSIENT };
    }
    const requestId =
      clipId === undefined
        ? `${HIGHLIGHT_STT_REQUEST_PREFIX}:${job.id}:${String(body.seq)}`
        : highlightClipSpeechRequestId(job.id, clipId, body.seq);
    const hints = await this.hintsFor(job, chain);
    const started = Date.now();
    // Never cut, also for a stopping job: the call is paid for once it is sent, and it ends in 60 s.
    const hear = (): Promise<HighlightTranscriptionOutcome> =>
      this.transcription.transcribe(wav, requestId, new AbortController().signal, undefined, hints);
    const outcome =
      clipId === undefined ? await hear() : await this.chargedClipHearing(job, requestId, hear);
    delivery.onUndelivered(() => {
      void this.bookForWorkerWhoLeft(job.id, body.seq, outcome, Date.now() - started, clipId);
    });
    return outcome;
  }

  /**
   * A clip heard again is a step of the quality wave the user pays for at its real cost (ADR-303): the
   * speech reply's reported cost, through the platform charge port, which reserves the call's largest
   * charge against the approved maximum before the audio is sent. A refusal, or a meter that cannot
   * answer, is a busy piece (the clip is then captioned from the stored transcript); a call that is
   * not heard, or whose cost is unknown, charges nothing. The whole-video speech stays the platform's.
   */
  private async chargedClipHearing(
    job: HighlightGatewayJob,
    requestId: string,
    hear: () => Promise<HighlightTranscriptionOutcome>,
  ): Promise<HighlightTranscriptionOutcome> {
    try {
      const charged = await this.charges.run(
        {
          category: HighlightPlatformChargeCategory.CLIP_REHEAR,
          jobId: job.id,
          userId: job.userId,
          requestId,
          signal: new AbortController().signal,
        },
        async () => {
          const outcome = await hear();
          const isHeard = outcome.kind === HighlightTranscriptionOutcomeKind.OK;
          return {
            value: outcome,
            isUsable: isHeard,
            costMicroUsd:
              isHeard && outcome.reply.costKnown ? BigInt(outcome.reply.costMicroUsd) : null,
          };
        },
      );
      return charged.kind === HighlightChargeOutcomeKind.PAUSED
        ? { kind: HighlightTranscriptionOutcomeKind.TRANSIENT }
        : charged.value;
    } catch (error: unknown) {
      if (
        error instanceof HighlightError &&
        error.code === HighlightErrorCode.HIGHLIGHT_BILLING_UNAVAILABLE
      ) {
        return { kind: HighlightTranscriptionOutcomeKind.TRANSIENT };
      }
      throw error;
    }
  }

  /**
   * The piece number must be one the source (or the clip) can make, and the calls are counted: a
   * job's whole-video pieces together, a clip's own pieces apart. A clip of up to 180 s is at most 37
   * pieces, four attempts each (a retry, a replay): the ceiling is that of its own length.
   */
  private async limitOf(
    job: HighlightGatewayJob,
    seq: number,
    clipId: string | undefined,
  ): Promise<{ counter: string; ceiling: number }> {
    if (clipId === undefined) {
      const chunks = Math.ceil(job.durationMs / HIGHLIGHT_STT_MIN_CHUNK_MS) + 1;
      // A chunk is sent in pieces, each with its own number (`highlightPieceSeq`).
      if (seq >= highlightPieceSeq(chunks, 0)) {
        throw highlightScopeRefusal('past the end of this source');
      }
      return {
        counter: HIGHLIGHT_GATEWAY_SPEECH_COUNTER,
        ceiling: maxHighlightPieces(job.durationMs) * HIGHLIGHT_GATEWAY_SPEECH_ATTEMPTS_PER_PIECE,
      };
    }
    const range = await this.repository.findClipRange(job.id, clipId);
    if (range === null) throw highlightScopeRefusal('not a clip of this job');
    const pieces = maxHighlightClipPieces(range.endMs - range.startMs);
    if (seq >= pieces) throw highlightScopeRefusal('past the end of this clip');
    return {
      counter: `${HIGHLIGHT_GATEWAY_CLIP_SPEECH_COUNTER}:${clipId}`,
      ceiling: pieces * HIGHLIGHT_GATEWAY_SPEECH_ATTEMPTS_PER_PIECE,
    };
  }

  /**
   * What file-service is told about this job's speech. Built here, in the API role, from the job and
   * its pinned policy: the worker names only a lease, a number and audio. A hint is an improvement, so
   * a policy that cannot be read gives none and the call goes as it used to.
   */
  private async hintsFor(
    job: HighlightGatewayJob,
    chain: HighlightSpeechChain,
  ): Promise<HighlightSpeechHints> {
    let models;
    try {
      const { config } = await this.policy.byVersion(job.policyVersion);
      const { platformModelChains } = config;
      models =
        chain === HighlightSpeechChain.SPEECH_CLIP
          ? platformModelChains.speechClip
          : platformModelChains.speech;
    } catch {
      this.logger.warn(
        `no speech model preference, the pinned policy is unreadable jobId=${job.id}`,
      );
    }
    return highlightSpeechHints({
      title: job.title,
      terms: highlightSpeechTermsOfJob(job),
      chain: models,
      // Research has run by the time a clip is heard again: its language beats the title's script.
      language:
        chain === HighlightSpeechChain.SPEECH_CLIP ? highlightSpeechBriefLanguage(job) : undefined,
    });
  }

  /** The worker books a speech cost from the reply it reads. One it never reads is booked here. */
  private async bookForWorkerWhoLeft(
    jobId: string,
    seq: number,
    outcome: HighlightTranscriptionOutcome,
    latencyMs: number,
    clipId?: string,
  ): Promise<void> {
    // A clip's piece numbers start at 0 like old TRANSCRIBE rows: its keys name the clip.
    const rows =
      clipId === undefined
        ? toHighlightOutcomeCostRows(jobId, seq, outcome, latencyMs)
        : toHighlightClipCostRows(jobId, clipId, seq, outcome, latencyMs);
    if (rows.length === 0) return;
    try {
      await this.speechCosts.recordSpeechCosts(jobId, rows);
      this.logger.warn(
        `speech cost booked for a lost reply jobId=${jobId} n=${String(rows.length)}`,
      );
    } catch {
      const spent = rows.reduce((sum, row) => sum + Number(row.costMicroUsd ?? 0), 0);
      this.logger.error(
        `speech cost not booked jobId=${jobId} n=${String(rows.length)} costMicroUsd=${String(spent)}`,
      );
    }
  }

  private isWav(bytes: Buffer): boolean {
    return (
      bytes.length > HIGHLIGHT_GATEWAY_WAV_HEADER_BYTES &&
      bytes.length <= HIGHLIGHT_STT_MAX_WAV_BYTES &&
      bytes.toString('latin1', 0, 4) === HIGHLIGHT_GATEWAY_WAV_RIFF &&
      bytes.toString('latin1', 8, HIGHLIGHT_GATEWAY_WAV_HEADER_BYTES) ===
        HIGHLIGHT_GATEWAY_WAV_FORMAT
    );
  }
}
