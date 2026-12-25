import { CachedSettingsReader } from '@claw/shared-settings';
import { Injectable, Logger } from '@nestjs/common';
import { fileSettingsRegistry } from '../../tunable-settings/settings/file.settings';
import {
  TranscribeMediaOutcome,
  TranscribeMediaRefusal,
  TranscriptionAttemptStatus,
  TranscriptionMetricSource,
  TranscriptionUnusableReason,
} from '../../../common/enums';
import { ANTIVIRUS_UNAVAILABLE_ERROR_CODE } from '../../../common/constants/clamav.constants';
import { BusinessException } from '../../../common/errors';
import { FileMediaMetricsService } from '../../metrics/services/file-media-metrics.service';
import { TranscriptionCapabilityClient } from '../clients/transcription-capability.client';
import {
  TRANSCRIBE_MEDIA_CALLER_TIMEOUT_MS,
  TRANSCRIBE_MEDIA_LABEL_PREFIX,
  TRANSCRIBE_MEDIA_LEDGER_SURFACE,
  TRANSCRIBE_MEDIA_MAX_BYTES,
  TRANSCRIBE_MEDIA_MAX_CONCURRENT,
  TRANSCRIBE_MEDIA_PLATFORM_USER,
} from '../constants/transcribe-media.constants';
import { TRANSCRIBE_READ_STILL_IMAGE_CODECS } from '../constants/transcribe-read.constants';
import {
  LOCAL_TRANSCRIPTION_PROVIDER,
  MAX_TRANSCRIBABLE_AUDIO_BYTES,
  TRANSCRIPTION_CALLS_PER_CANDIDATE,
} from '../constants/transcription.constants';
import { TRANSCRIBE_REPLY_MARGIN_MS } from '../constants/transcription-deadline.constants';
import {
  VIDEO_AUDIO_MIME_TYPE,
  VIDEO_MAX_PIXELS,
  VIDEO_TRANSCRIPTION_INSTRUCTION,
} from '../constants/video-processing.constants';
import { type TranscribeMediaDto } from '../dto/transcribe-media.dto';
import { type TranscribeChunkCaller } from '../types/transcribe-chunk.types';
import { type RecordingScanTarget } from '../types/transcribe-read.types';
import {
  type ReadableRecording,
  type RecordingPreparation,
  type TranscribedPart,
  type TranscribeMediaResult,
} from '../types/transcribe-media.types';
import {
  type TranscriptionCapability,
  type TranscriptionRunOutcome,
  type TranscriptionUnusableCall,
} from '../types/transcription.types';
import { type MediaWorkspace } from '../types/video-processing.types';
import { probeAudioSeconds } from '../utilities/audio-duration.utility';
import { probePeakVolumeDb } from '../utilities/audio-level.utility';
import {
  pricedModelOf,
  refusedRecording,
  silentRecording,
  timedSegmentsOf,
  worstCaseCallUsage,
} from '../utilities/transcribe-media.utility';
import { classifyReadMedia } from '../utilities/transcribe-read-media.utility';
import { isSilentPeak } from '../utilities/volume-detect.utility';
import { recordingScanTarget } from '../utilities/transcribe-scan.utility';
import { FileSecurityManager } from './file-security.manager';
import { TranscriptionCostManager } from './transcription-cost.manager';
import { TranscriptionManager } from './transcription.manager';
import { VideoMediaManager } from './video-media.manager';

/**
 * ADR-251 — one recording a user linked in research, read as timed text at the PLATFORM's cost.
 * The length is measured and capped BEFORE any provider call, and no model is asked whose worst
 * case (its one retry included) could pass the caller's money cap. Nothing is stored.
 */
@Injectable()
export class TranscriptionMediaManager {
  private readonly logger = new Logger(TranscriptionMediaManager.name);
  private inFlight = 0;

  constructor(
    private readonly capabilityClient: TranscriptionCapabilityClient,
    private readonly transcription: TranscriptionManager,
    private readonly media: VideoMediaManager,
    private readonly costs: TranscriptionCostManager,
    private readonly metrics: FileMediaMetricsService,
    private readonly security: FileSecurityManager,
    private readonly settings: CachedSettingsReader,
  ) {}

  private silenceBelowDb(): number {
    return Number(this.settings.get(fileSettingsRegistry.settings.sttSilencePeakDb.key));
  }

  async transcribe(
    dto: TranscribeMediaDto,
    caller: TranscribeChunkCaller,
  ): Promise<TranscribeMediaResult> {
    const deadlineAt =
      Date.now() +
      (caller.timeoutMs ?? TRANSCRIBE_MEDIA_CALLER_TIMEOUT_MS) -
      TRANSCRIBE_REPLY_MARGIN_MS;
    if (this.inFlight >= TRANSCRIBE_MEDIA_MAX_CONCURRENT) {
      return refusedRecording(TranscribeMediaRefusal.BUSY);
    }
    this.inFlight += 1;
    try {
      const prepared = await this.prepare(dto);
      return prepared.ready
        ? await this.read(dto, prepared.audio, deadlineAt, caller)
        : prepared.result;
    } finally {
      this.inFlight -= 1;
    }
  }

  /** The audio to send and its measured length, or why nothing will be sent. */
  private async prepare(dto: TranscribeMediaDto): Promise<RecordingPreparation> {
    const bytes = Buffer.from(dto.contentBase64, 'base64');
    if (bytes.length === 0 || bytes.length > TRANSCRIBE_MEDIA_MAX_BYTES) {
      return this.notReady(
        bytes.length === 0 ? TranscribeMediaRefusal.UNREADABLE : TranscribeMediaRefusal.TOO_LARGE,
      );
    }
    // A site's generic type says nothing: the extension then decides.
    const mime = /^(?:audio|video)\//u.test(dto.mimeType) ? dto.mimeType : undefined;
    const kind = classifyReadMedia(dto.fileName, mime);
    if (kind === null) {
      return this.notReady(TranscribeMediaRefusal.UNSUPPORTED);
    }
    // ADR-262: bytes fetched from a link are scanned BEFORE ffprobe, ffmpeg or any provider. A refusal is
    // this route's own answer (REFUSED, nothing spent), never a thrown error the caller would book.
    const unsafe = await this.scanRefusal(recordingScanTarget(kind, dto.fileName), bytes);
    if (unsafe !== null) {
      return this.notReady(unsafe);
    }
    if (kind.kind === 'video' || (await this.holdsRealVideo(bytes))) {
      return this.media.withBufferWorkspace(bytes, (workspace) =>
        this.prepareTrack(workspace, dto.maxSeconds),
      );
    }
    return this.prepareAudio(bytes, kind.mimeType, dto.maxSeconds);
  }

  /** Why the pipeline refused these bytes, or null when they passed. The scanner being down is not a verdict. */
  private async scanRefusal(
    target: RecordingScanTarget,
    bytes: Buffer,
  ): Promise<TranscribeMediaRefusal | null> {
    try {
      await this.security.assertClean(target.filename, target.mimeType, bytes);
      return null;
    } catch (error: unknown) {
      if (!(error instanceof BusinessException)) {
        throw error;
      }
      this.logger.warn(`scanRefusal: recording refused (${error.code})`);
      return error.code === ANTIVIRUS_UNAVAILABLE_ERROR_CODE
        ? TranscribeMediaRefusal.SCANNER_UNAVAILABLE
        : TranscribeMediaRefusal.REJECTED;
    }
  }

  private async prepareAudio(
    bytes: Buffer,
    mimeType: string,
    maxSeconds: number,
  ): Promise<RecordingPreparation> {
    if (bytes.length > MAX_TRANSCRIBABLE_AUDIO_BYTES) {
      return this.notReady(TranscribeMediaRefusal.TOO_LARGE);
    }
    const base64 = bytes.toString('base64');
    const seconds = await probeAudioSeconds(base64);
    // Unlike an upload there is no byte-derived estimate here: an unmeasured clip cannot be capped.
    if (seconds === undefined) {
      return this.notReady(TranscribeMediaRefusal.UNREADABLE);
    }
    if (seconds > maxSeconds) {
      return this.notReady(TranscribeMediaRefusal.TOO_LONG, seconds);
    }
    const peakDb = await probePeakVolumeDb(base64);
    return isSilentPeak(peakDb, this.silenceBelowDb())
      ? { ready: false, result: silentRecording(seconds) }
      : { ready: true, audio: { base64, mimeType, sizeBytes: bytes.length, seconds } };
  }

  /** The audio TRACK of a video only: no frames, so no vision cost. */
  private async prepareTrack(
    workspace: MediaWorkspace,
    maxSeconds: number,
  ): Promise<RecordingPreparation> {
    const probe = await this.media.probe(workspace);
    if (
      !probe.ok ||
      probe.summary.durationMs <= 0 ||
      (probe.summary.hasVideo && probe.summary.width * probe.summary.height > VIDEO_MAX_PIXELS)
    ) {
      return this.notReady(TranscribeMediaRefusal.UNREADABLE);
    }
    const seconds = Math.ceil(probe.summary.durationMs / 1000);
    if (seconds > maxSeconds) {
      return this.notReady(TranscribeMediaRefusal.TOO_LONG, seconds);
    }
    if (!probe.summary.hasAudio) {
      return this.notReady(TranscribeMediaRefusal.NO_AUDIO_TRACK, seconds);
    }
    const track = await this.media.extractAudio(workspace, probe.summary.durationMs);
    if (track === null) {
      return this.notReady(TranscribeMediaRefusal.UNREADABLE, seconds);
    }
    const peakDb = await this.media.measurePeakVolume(workspace);
    if (isSilentPeak(peakDb, this.silenceBelowDb())) {
      return { ready: false, result: silentRecording(seconds) };
    }
    const audio = {
      base64: track.toString('base64'),
      mimeType: VIDEO_AUDIO_MIME_TYPE,
      sizeBytes: track.length,
      seconds,
    };
    return { ready: true, audio };
  }

  /** A video renamed to .mp3 is still read as video, so its length is the probed one. */
  private async holdsRealVideo(bytes: Buffer): Promise<boolean> {
    try {
      const probe = await this.media.withBufferWorkspace(bytes, (workspace) =>
        this.media.probe(workspace),
      );
      return (
        probe.ok &&
        probe.summary.hasVideo &&
        !TRANSCRIBE_READ_STILL_IMAGE_CODECS.includes(probe.summary.videoCodec ?? '')
      );
    } catch {
      return false;
    }
  }

  private async read(
    dto: TranscribeMediaDto,
    audio: ReadableRecording,
    deadlineAt: number,
    caller: TranscribeChunkCaller,
  ): Promise<TranscribeMediaResult> {
    const found = await this.candidates();
    if (found.length === 0) {
      return refusedRecording(TranscribeMediaRefusal.NO_PROVIDER, audio.seconds);
    }
    const affordable = await this.affordable(found, audio, dto.maxCostMicroUsd);
    if (affordable.length === 0) {
      return refusedRecording(TranscribeMediaRefusal.COST_CAP, audio.seconds);
    }
    const startedAt = Date.now();
    const outcome = await this.transcription.runCandidates(
      {
        fileId: `${TRANSCRIBE_MEDIA_LABEL_PREFIX}:${dto.requestId}`,
        userId: TRANSCRIBE_MEDIA_PLATFORM_USER,
        base64: audio.base64,
        mimeType: audio.mimeType,
        sizeBytes: audio.sizeBytes,
        audioSeconds: audio.seconds,
        maxAudioSeconds: audio.seconds,
        platformPaid: true,
        instruction: VIDEO_TRANSCRIPTION_INSTRUCTION,
        needsSegments: true,
        deadlineAt,
        hasCallerLeft: caller.hasLeft,
      },
      affordable,
    );
    if (outcome === null) {
      return refusedRecording(TranscribeMediaRefusal.NO_PROVIDER, audio.seconds);
    }
    this.metrics.recordTranscriptionJob(
      TranscriptionMetricSource.RESEARCH_MEDIA,
      outcome.status,
      Date.now() - startedAt,
    );
    const result = await this.toResult(dto.requestId, outcome, audio);
    // The reply carries the cost to research-service. Only a reply that is never written is booked
    // here, so exactly one side books it.
    caller.onUndelivered(() => {
      void this.bookForCallerWhoLeft(outcome, audio);
    });
    return result;
  }

  /**
   * The first model whose worst case fits the money cap, with the one retry the walk may take, plus
   * the free local one as its fallback. A model with no readable price never fits: what cannot be
   * priced cannot be capped.
   */
  private async affordable(
    candidates: TranscriptionCapability[],
    audio: ReadableRecording,
    maxCostMicroUsd: number,
  ): Promise<TranscriptionCapability[]> {
    const local = candidates.filter((c) => c.provider === LOCAL_TRANSCRIPTION_PROVIDER);
    for (const capability of candidates) {
      if (capability.provider === LOCAL_TRANSCRIPTION_PROVIDER) {
        return local;
      }
      const worst = await this.costs.estimate(
        capability.provider,
        pricedModelOf(capability),
        worstCaseCallUsage(audio.seconds),
        { sizeBytes: audio.sizeBytes, measuredSeconds: audio.seconds },
      );
      if (
        worst.costKnown &&
        worst.costMicroUsd * TRANSCRIPTION_CALLS_PER_CANDIDATE <= maxCostMicroUsd
      ) {
        return [capability, ...local];
      }
    }
    return local;
  }

  private async toResult(
    requestId: string,
    outcome: TranscriptionRunOutcome,
    audio: ReadableRecording,
  ): Promise<TranscribeMediaResult> {
    const priced = { sizeBytes: audio.sizeBytes, measuredSeconds: audio.seconds };
    const calls = await Promise.all(
      outcome.unusableCalls.map((call) => this.costs.price(call, priced)),
    );
    const answered =
      outcome.status === TranscriptionAttemptStatus.COMPLETED
        ? await this.costs.estimate(
            outcome.capability.provider,
            outcome.model,
            outcome.result,
            priced,
          )
        : null;
    const all = [...calls, ...(answered === null ? [] : [answered])];
    const spent = {
      provider: outcome.capability.provider,
      model: outcome.model.length > 0 ? outcome.model : null,
      durationSeconds: audio.seconds,
      costMicroUsd: all.reduce((sum, call) => sum + call.costMicroUsd, 0),
      costKnown: all.every((call) => call.costKnown),
    };
    this.logger.log(
      `toResult: requestId=${requestId} status=${outcome.status} provider=${spent.provider} seconds=${String(audio.seconds)} costMicroUsd=${String(spent.costMicroUsd)} costKnown=${String(spent.costKnown)}`,
    );
    return { ...spent, ...(await this.transcriptOf(outcome, audio.seconds, audio.base64)) };
  }

  private async transcriptOf(
    outcome: TranscriptionRunOutcome,
    seconds: number,
    base64: string,
  ): Promise<TranscribedPart> {
    if (outcome.status !== TranscriptionAttemptStatus.COMPLETED) {
      const blocked = outcome.status === TranscriptionAttemptStatus.FAILED && outcome.isPermanent;
      return {
        outcome: TranscribeMediaOutcome.FAILED,
        reason: blocked ? TranscribeMediaRefusal.BLOCKED : TranscribeMediaRefusal.PROVIDER_FAILED,
        segments: [],
        language: null,
      };
    }
    const segments = (await this.transcription.isNoSpeech(outcome.transcript, { base64 }))
      ? []
      : timedSegmentsOf(outcome.transcript, outcome.result, seconds);
    return {
      outcome:
        segments.length === 0
          ? TranscribeMediaOutcome.NO_SPEECH
          : TranscribeMediaOutcome.TRANSCRIBED,
      reason: null,
      segments,
      language: outcome.result.language ?? null,
    };
  }

  /** The caller hung up, so nobody reads the reply that carries the costs: this ledger takes them. */
  private async bookForCallerWhoLeft(
    outcome: TranscriptionRunOutcome,
    audio: ReadableRecording,
  ): Promise<void> {
    const delivered: TranscriptionUnusableCall[] =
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
    for (const call of [...outcome.unusableCalls, ...delivered]) {
      await this.costs.recordPlatformCost(TRANSCRIBE_MEDIA_LEDGER_SURFACE, call, {
        sizeBytes: audio.sizeBytes,
        measuredSeconds: audio.seconds,
      });
    }
  }

  private async candidates(): Promise<TranscriptionCapability[]> {
    try {
      return await this.capabilityClient.findCapableModels();
    } catch (error: unknown) {
      this.logger.error(
        `candidates: capability lookup failed — ${error instanceof Error ? error.message : String(error)}`,
      );
      return [];
    }
  }

  private notReady(reason: TranscribeMediaRefusal, seconds = 0): RecordingPreparation {
    return { ready: false, result: refusedRecording(reason, seconds) };
  }
}
