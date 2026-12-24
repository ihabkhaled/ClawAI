import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { TranscribeChunkPayer } from '@claw/shared-types';
import {
  TranscribeChunkErrorCode,
  TranscriptionAttemptStatus,
  TranscriptionUnusableReason,
} from '../../../common/enums';
import { TranscribeChunkException } from '../../../common/errors';
import { FileMediaMetricsService } from '../../metrics/services/file-media-metrics.service';
import { TranscriptionCapabilityClient } from '../clients/transcription-capability.client';
import {
  TRANSCRIBE_CHUNK_BLOCKED_MESSAGE,
  TRANSCRIBE_CHUNK_EMPTY_MESSAGE,
  TRANSCRIBE_CHUNK_FAILED_MESSAGE,
  TRANSCRIBE_CHUNK_MAX_BYTES,
  TRANSCRIBE_CHUNK_MAX_SECONDS,
  TRANSCRIBE_CHUNK_PAYERS,
  TRANSCRIBE_CHUNK_PROVIDER_REFUSED_MESSAGE,
  TRANSCRIBE_CHUNK_TOO_LARGE_MESSAGE,
  TRANSCRIBE_CHUNK_TOO_LONG_MESSAGE,
  TRANSCRIBE_CHUNK_UNAVAILABLE_MESSAGE,
} from '../constants/transcribe-chunk.constants';
import { TRANSCRIBE_CHUNK_SCAN_NAME } from '../constants/byte-scan.constants';
import { TRANSCRIBE_REPLY_MARGIN_MS } from '../constants/transcription-deadline.constants';
import { type TranscribeChunkDto } from '../dto/transcribe-chunk.dto';
import {
  type TranscribeChunkCaller,
  type TranscribeChunkFailedAttempt,
  type TranscribeChunkPayerProfile,
  type TranscribeChunkResult,
  type TranscriptionPricedAudio,
} from '../types/transcribe-chunk.types';
import {
  type TranscriptionCapability,
  type TranscriptionRunOutcome,
} from '../types/transcription.types';
import { probeAudioSeconds } from '../utilities/audio-duration.utility';
import {
  buildChunkInstruction,
  cleanChunkContext,
  isoLanguageOf,
} from '../utilities/transcribe-chunk-hints.utility';
import { preferCandidates } from '../utilities/transcription-candidates.utility';
import { givesWordTimes, timedFirst } from '../utilities/transcription-order.utility';
import {
  isNonSpeechChunk,
  splitChunkLanguageTag,
} from '../utilities/transcribe-chunk-language.utility';
import { FileSecurityManager } from './file-security.manager';
import { TranscriptionCostManager } from './transcription-cost.manager';
import { TranscriptionManager } from './transcription.manager';

/**
 * ADR-221 — one Live Intelligence audio chunk read as text at the PLATFORM's
 * cost (`POST /internal/files/transcribe-chunk`). See
 * `transcribe-chunk.constants.ts` for the design record.
 *
 * Reuses, and does not rewrite, `TranscriptionManager#runCandidates` (the
 * ranked Gemini → OpenAI → LOCAL walk, its retry and fall-through rules) with
 * `platformPaid: true`: no wallet hold, an empty answer is `noSpeech`. Nothing
 * is persisted and no event is published.
 */
@Injectable()
export class TranscriptionChunkManager {
  private readonly logger = new Logger(TranscriptionChunkManager.name);

  constructor(
    private readonly capabilityClient: TranscriptionCapabilityClient,
    private readonly transcription: TranscriptionManager,
    private readonly costs: TranscriptionCostManager,
    private readonly metrics: FileMediaMetricsService,
    private readonly security: FileSecurityManager,
  ) {}

  async transcribe(
    dto: TranscribeChunkDto,
    caller: TranscribeChunkCaller = { hasLeft: () => false, onUndelivered: () => {} },
  ): Promise<TranscribeChunkResult> {
    // The caller's clock started when it sent the request: the probe below counts against it.
    const receivedAt = Date.now();
    const bytes = this.sizedBytes(dto);
    // ADR-262: the whole pipeline (magic bytes + ClamAV) BEFORE ffprobe or any provider sees the bytes.
    // It rides the one clamd client, so a dead scanner is the existing fail-fast window, not a new wait.
    await this.security.assertClean(
      TRANSCRIBE_CHUNK_SCAN_NAME,
      dto.mimeType.split(';')[0]?.trim().toLowerCase() ?? dto.mimeType,
      bytes,
    );
    const base64 = bytes.toString('base64');
    // Fails open: an unmeasurable chunk keeps the byte-derived estimate, and the
    // 2 MiB ceiling still bounds it.
    const seconds = await probeAudioSeconds(base64);
    if (seconds !== undefined && seconds > TRANSCRIBE_CHUNK_MAX_SECONDS) {
      throw this.refuse(
        TranscribeChunkErrorCode.TOO_LONG,
        TRANSCRIBE_CHUNK_TOO_LONG_MESSAGE,
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }

    const startedAt = Date.now();
    // Background text is untrusted and never logged; a hint is not a promise (the speech decides).
    const context = cleanChunkContext(dto.context);
    const speechLanguage = isoLanguageOf(dto.languageHint);
    const payer = TRANSCRIBE_CHUNK_PAYERS[dto.payer ?? TranscribeChunkPayer.LIVE_INTELLIGENCE];
    const asked = await this.candidates(dto);
    const candidates = payer.needsWordTimes
      ? await this.timedPricedFirst(asked, dto.requestId)
      : asked;
    const outcome = await this.transcription.runCandidates(
      {
        fileId: `${payer.labelPrefix}:${dto.requestId}`,
        userId: payer.userId,
        base64,
        mimeType: dto.mimeType,
        sizeBytes: bytes.length,
        platformPaid: true,
        instruction: buildChunkInstruction({ languageHint: dto.languageHint, context }),
        deadlineAt:
          receivedAt + (caller.timeoutMs ?? payer.callerTimeoutMs) - TRANSCRIBE_REPLY_MARGIN_MS,
        hasCallerLeft: caller.hasLeft,
        ...(seconds === undefined ? {} : { audioSeconds: seconds }),
        ...(speechLanguage === undefined ? {} : { speechLanguage }),
        ...(context === undefined ? {} : { speechPrompt: context }),
      },
      candidates,
    );
    if (outcome === null) {
      throw this.unavailable();
    }
    this.metrics.recordTranscriptionJob(payer.metricSource, outcome.status, Date.now() - startedAt);
    const audio: TranscriptionPricedAudio = {
      sizeBytes: bytes.length,
      ...(seconds === undefined ? {} : { measuredSeconds: seconds }),
    };
    try {
      return await this.toResult(dto, payer, outcome, audio, seconds);
    } finally {
      // The reply carries every cost to the caller. Only one that is never written is booked here,
      // so exactly one side books each call.
      caller.onUndelivered(() => {
        void this.bookForCallerWhoLeft(dto, payer, outcome, audio);
      });
    }
  }

  /**
   * The caller hung up, so nobody will read the reply that carries the costs: every call of the
   * request goes into this service's ledger, a good answer as `UNDELIVERED` with its real usage.
   */
  /** The decoded audio, or a refusal for nothing or more than a chunk may be. */
  private sizedBytes(dto: TranscribeChunkDto): Buffer {
    const bytes = Buffer.from(dto.contentBase64, 'base64');
    if (bytes.length === 0) {
      throw this.refuse(
        TranscribeChunkErrorCode.EMPTY_AUDIO,
        TRANSCRIBE_CHUNK_EMPTY_MESSAGE,
        HttpStatus.BAD_REQUEST,
      );
    }
    if (bytes.length > TRANSCRIBE_CHUNK_MAX_BYTES) {
      throw this.refuse(
        TranscribeChunkErrorCode.TOO_LARGE,
        TRANSCRIBE_CHUNK_TOO_LARGE_MESSAGE,
        HttpStatus.PAYLOAD_TOO_LARGE,
      );
    }
    return bytes;
  }

  private async bookForCallerWhoLeft(
    dto: TranscribeChunkDto,
    payer: TranscribeChunkPayerProfile,
    outcome: TranscriptionRunOutcome,
    audio: TranscriptionPricedAudio,
  ): Promise<void> {
    const delivered =
      outcome.status === TranscriptionAttemptStatus.COMPLETED
        ? [
            {
              provider: outcome.capability.provider,
              model: outcome.model,
              reason: TranscriptionUnusableReason.UNDELIVERED,
              result: outcome.result,
            },
          ]
        : [];
    const calls = [...outcome.unusableCalls, ...delivered];
    this.logger.warn(
      `bookForCallerWhoLeft: requestId=${dto.requestId} surface=${payer.surface} calls=${String(calls.length)}`,
    );
    for (const call of calls) {
      await this.costs.recordPlatformCost(payer.surface, call, audio);
    }
  }

  private async toResult(
    dto: TranscribeChunkDto,
    payer: TranscribeChunkPayerProfile,
    outcome: TranscriptionRunOutcome,
    audio: TranscriptionPricedAudio,
    seconds: number | undefined,
  ): Promise<TranscribeChunkResult> {
    const failedAttempts = await Promise.all(
      outcome.unusableCalls.map((call) => this.costs.price(call, audio)),
    );
    if (outcome.status !== TranscriptionAttemptStatus.COMPLETED) {
      // FAILED (every candidate failed, or a terminal error). REFUSED and
      // CANCELLED cannot happen: no hold is taken and no signal is passed.
      this.logger.warn(
        `toResult: requestId=${dto.requestId} status=${outcome.status} provider=${outcome.capability.provider} billedAttempts=${String(failedAttempts.length)}`,
      );
      throw this.failure(outcome, failedAttempts);
    }
    const { provider } = outcome.capability;
    const { costMicroUsd, costKnown } = await this.costs.estimate(
      provider,
      outcome.model,
      outcome.result,
      audio,
    );
    const words = payer.needsWordTimes ? (outcome.result.words ?? []) : [];
    const tagged = splitChunkLanguageTag(outcome.transcript);
    // Fake clock stamps or "[Music]" alone are not speech: nothing for a caption.
    const noSpeech = isNonSpeechChunk(tagged.text);
    const language = outcome.result.language ?? tagged.language;
    this.logger.log(
      `toResult: requestId=${dto.requestId} provider=${provider} model=${outcome.model} chars=${String(tagged.text.length)} language=${language ?? 'none'} noSpeech=${String(noSpeech)} costKnown=${String(costKnown)}`,
    );
    return {
      text: noSpeech ? '' : tagged.text,
      language,
      provider,
      model: outcome.model.length > 0 ? outcome.model : null,
      durationSeconds: seconds ?? Math.ceil(outcome.result.durationSeconds ?? 0),
      costMicroUsd,
      costKnown,
      noSpeech,
      failedAttempts,
      ...(words.length === 0 || noSpeech ? {} : { words }),
    };
  }

  /** A content-policy block is permanent (422, never retry); everything else may pass (502). */
  private failure(
    outcome: TranscriptionRunOutcome,
    failedAttempts: readonly TranscribeChunkFailedAttempt[],
  ): TranscribeChunkException {
    const failed = outcome.status === TranscriptionAttemptStatus.FAILED ? outcome : null;
    if (failed?.isPermanent === true) {
      return new TranscribeChunkException(
        TranscribeChunkErrorCode.BLOCKED,
        TRANSCRIBE_CHUNK_BLOCKED_MESSAGE,
        HttpStatus.UNPROCESSABLE_ENTITY,
        failedAttempts,
      );
    }
    if (failed?.isEveryProviderRefused === true) {
      return new TranscribeChunkException(
        TranscribeChunkErrorCode.PROVIDER_REFUSED,
        TRANSCRIBE_CHUNK_PROVIDER_REFUSED_MESSAGE,
        HttpStatus.SERVICE_UNAVAILABLE,
        failedAttempts,
      );
    }
    return new TranscribeChunkException(
      TranscribeChunkErrorCode.FAILED,
      TRANSCRIBE_CHUNK_FAILED_MESSAGE,
      HttpStatus.BAD_GATEWAY,
      failedAttempts,
    );
  }

  private async candidates(dto: TranscribeChunkDto): Promise<TranscriptionCapability[]> {
    try {
      const candidates = await this.capabilityClient.findCapableModels();
      if (candidates.length === 0) {
        throw this.unavailable();
      }
      return preferCandidates(await this.preferredModels(dto), candidates);
    } catch (error: unknown) {
      if (error instanceof TranscribeChunkException) {
        throw error;
      }
      this.logger.error(
        `candidates: capability lookup failed — ${error instanceof Error ? error.message : String(error)}`,
      );
      throw this.unavailable();
    }
  }

  /**
   * Highlights captions want a time for every word: a vendor that returns them AND has a price
   * goes first, the others follow in their order. With none priced and configured, the walk is the
   * one that worked before word times (no time, same vendors first), and the log says so. Never an error:
   * a chunk is always heard.
   */
  private async timedPricedFirst(
    candidates: TranscriptionCapability[],
    requestId: string,
  ): Promise<TranscriptionCapability[]> {
    const timed = candidates.filter(givesWordTimes);
    const priced: TranscriptionCapability[] = [];
    for (const capability of timed) {
      if (await this.costs.isPriced(capability.provider, capability.model)) {
        priced.push(capability);
      }
    }
    if (priced.length === 0) {
      this.logger.warn(
        `timedPricedFirst: requestId=${requestId} no word-time vendor is priced and configured (configured=${String(timed.length)}), hearing the chunk without word times`,
      );
      // The unpriced timed vendors stay in the walk, but only after every vendor that worked before.
      return timedFirst(candidates, (capability) => !timed.includes(capability));
    }
    return timedFirst(candidates, (capability) => priced.includes(capability));
  }

  /** The caller's own picks the catalog can serve; a lookup that fails only drops the preference. */
  private async preferredModels(dto: TranscribeChunkDto): Promise<TranscriptionCapability[]> {
    if (dto.models === undefined || dto.models.length === 0) {
      return [];
    }
    try {
      return await this.capabilityClient.findPreferredModels(dto.models);
    } catch (error: unknown) {
      this.logger.warn(
        `preferredModels: lookup failed, using the normal walk — ${error instanceof Error ? error.message : String(error)}`,
      );
      return [];
    }
  }

  private unavailable(): TranscribeChunkException {
    return this.refuse(
      TranscribeChunkErrorCode.UNAVAILABLE,
      TRANSCRIBE_CHUNK_UNAVAILABLE_MESSAGE,
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }

  private refuse(
    code: TranscribeChunkErrorCode,
    message: string,
    status: HttpStatus,
  ): TranscribeChunkException {
    return new TranscribeChunkException(code, message, status);
  }
}
