import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { CachedSettingsReader } from '@claw/shared-settings';
import {
  EventPattern,
  type FileTranscribeCompletedPayload,
  type FileTranscribeFailedPayload,
  type FileTranscribeFailureReasonCode,
  type FileTranscribeRequestedPayload,
  PaygSurface,
} from '@claw/shared-types';
import { type File, FileIngestionStatus } from '../../../generated/prisma';
import { readFile } from '../../../common/utilities';
import { FilesRepository } from '../repositories/files.repository';
import { fileSettingsRegistry } from '../../tunable-settings/settings/file.settings';
import { TranscriptionCapabilityClient } from '../clients/transcription-capability.client';
import { TranscriptionCostManager } from './transcription-cost.manager';
import { TranscriptionMeterManager } from './transcription-meter.manager';
import { TranscriptionTrialGateManager } from './transcription-trial-gate.manager';
import {
  DerivedTranscriptionStatus,
  MediaJobKind,
  TranscriptionAttemptStatus,
  TranscriptionCreditRefusalCode,
  TranscriptionFailureKind,
  TranscriptionMetricOutcome,
  TranscriptionMetricSource,
  TranscriptionReserveStatus,
  TranscriptionResponseIssue,
  TranscriptionUnusableReason,
} from '../../../common/enums';
import { FileMediaMetricsService } from '../../metrics/services/file-media-metrics.service';
import { TranscriptionResponseError } from '../../../common/errors';
import { transcribeWithGemini } from '../adapters/gemini-transcription.adapter';
import { transcribeWithGeminiTranscribe } from '../adapters/gemini-transcribe.adapter';
import { transcribeWithOpenAi } from '../adapters/openai-transcription.adapter';
import {
  AUDIO_PLACEHOLDER_PREFIX,
  GEMINI_DEDICATED_TRANSCRIPTION_MODEL,
  GEMINI_TRANSCRIPTION_DEFAULT_BASE_URL,
  GROQ_TRANSCRIPTION_DEFAULT_BASE_URL,
  LOCAL_TRANSCRIPTION_MODEL,
  LOCAL_TRANSCRIPTION_PROVIDER,
  OPENAI_TRANSCRIPTION_DEFAULT_BASE_URL,
  TRANSCRIPTION_CONTENT_BLOCKED_MESSAGE,
  TRANSCRIPTION_EMPTY_TRANSCRIPT_ERROR,
  TRANSCRIPTION_INCOMPLETE_MESSAGE,
  TRANSCRIPTION_INSTRUCTION,
  TRANSCRIPTION_NO_CAPABLE_CONNECTOR_MESSAGE,
  TRANSCRIPTION_NO_USABLE_MODEL_MESSAGE,
  TRANSCRIPTION_PROVIDER_BUSY_MESSAGE,
  TRANSCRIPTION_PROVIDER_FAILED_MESSAGE,
  TRANSCRIPTION_PROVIDER_GEMINI,
  TRANSCRIPTION_PROVIDER_GROQ,
  TRANSCRIPTION_PROVIDER_TIMEOUT_MS,
  TRANSCRIPTION_PROVIDER_UNAVAILABLE_MESSAGE,
  TRANSCRIPTION_REFUSAL_ERROR,
  TRANSCRIPTION_TOO_LARGE_MESSAGE,
} from '../constants/transcription.constants';
import { TRANSCRIPT_NO_SPEECH_FILE_LINE } from '../constants/transcript-speech.constants';
import { TRANSCRIBE_CHUNK_MAX_SECONDS } from '../constants/transcribe-chunk.constants';
import { TRANSCRIBE_MIN_PROVIDER_CALL_MS } from '../constants/transcription-deadline.constants';
import {
  type OpenAiSpeechHints,
  type TranscriptionAttemptOutcome,
  type TranscriptionAudioBytes,
  type TranscriptionCalledModel,
  type TranscriptionCallTrace,
  type TranscriptionCandidateOutcome,
  type TranscriptionCapability,
  type TranscriptionMeterHold,
  type TranscriptionProviderRefusal,
  type TranscriptionProviderResult,
  type TranscriptionRequestContext,
  type TranscriptionRunOutcome,
  type TranscriptionUnusableCall,
  type TranscriptionWalkState,
} from '../types/transcription.types';
import {
  type DerivedAudioTranscriptionInput,
  type DerivedAudioTranscriptionOutcome,
} from '../types/video-processing.types';
import { transcribeJobSchema } from '../dto/transcribe-job.dto';
import {
  classifyTranscriptionFailure,
  isModelAudioRefusal,
} from '../utilities/transcription-error.utility';
import { unusableReasonOf } from '../utilities/transcription-unusable.utility';
import {
  unansweredReasonOf,
  unansweredUsageBound,
} from '../utilities/transcription-unanswered.utility';
import { waitForTranscriptionBackoff } from '../utilities/transcription-backoff.utility';
import { stripGeminiModelsPrefix } from '../utilities/transcription-format.utility';
import { isInstructionFollower, rankForSegments } from '../utilities/transcription-order.utility';
import { openAiTranscriptionModel } from '../utilities/transcription-model.utility';
import { probeAudioSeconds } from '../utilities/audio-duration.utility';
import { probePeakVolumeDb } from '../utilities/audio-level.utility';
import { isSilentPeak } from '../utilities/volume-detect.utility';
import { isNoSpeechTranscript } from '../utilities/transcript-speech.utility';
import {
  estimateTranscriptOutputTokens,
  holdAudioSeconds,
  isPerSecondPricedProvider,
  reportsOwnAudioLength,
} from '../utilities/transcription-payg.utility';
import { type FileRow } from '../types/files.types';
import {
  type SttHintFields,
  type SttHintInput,
  type SttLanguageProfile,
} from '../types/stt-accuracy.types';
import {
  buildRecheckInstruction,
  buildSttInstruction,
  cleanSttContext,
  isoLanguageOf,
  normaliseLanguageHint,
  resolveSttLanguageProfile,
  sttHintFields,
} from '../utilities/stt-hints.utility';
import { acceptRecheck, assessTranscriptRisk } from '../utilities/stt-risk.utility';
import { pickRecheckCapability, preferredModelsFor } from '../utilities/stt-model-order.utility';
import { normalizeSpeechBytes } from '../utilities/stt-normalize.utility';
import { preferCandidates } from '../utilities/transcription-candidates.utility';

/**
 * B6b — turns an uploaded audio file into a transcript, out of band.
 *
 * Shape copied from `FileProcessingManager#runOcrFallback`: extra async work
 * that lives INSIDE file-service, updates the row through
 * `FilesRepository.saveExtractionResult` and narrates itself on the bus. The
 * write stays in-process deliberately — there is no HTTP route that sets
 * `extractedText`, and adding one would hand every other service a way to
 * rewrite what a model is shown for a file.
 *
 * The row is never destroyed on failure. An audio upload has already reached
 * COMPLETED with a readable placeholder by the time the job runs; a failed
 * transcription records WHY in `extractionError` and leaves that placeholder
 * alone, because turning a usable attachment into a FAILED row would be a
 * worse outcome than the missing transcript.
 */
@Injectable()
export class TranscriptionManager implements OnModuleInit {
  private readonly logger = new Logger(TranscriptionManager.name);
  /** In this process only: another instance learns it from its own first refused call. */
  private readonly refusedProviders = new Map<string, TranscriptionProviderRefusal>();

  constructor(
    private readonly filesRepository: FilesRepository,
    private readonly rabbitMQService: RabbitMQService,
    private readonly capabilityClient: TranscriptionCapabilityClient,
    private readonly meter: TranscriptionMeterManager,
    private readonly metrics: FileMediaMetricsService,
    private readonly costs: TranscriptionCostManager,
    private readonly settings: CachedSettingsReader,
    private readonly trialGate: TranscriptionTrialGateManager,
  ) {}

  /** A number setting, read from the cached registry (the default until it loads, never a throw). */
  private num(definition: { key: string }): number {
    return Number(this.settings.get(definition.key));
  }

  private flag(definition: { key: string }): boolean {
    return this.settings.get(definition.key) === true;
  }

  private text(definition: { key: string }): string {
    return String(this.settings.get(definition.key));
  }

  private get maxAudioBytes(): number {
    return this.num(fileSettingsRegistry.settings.sttMaxAudioBytes);
  }

  /**
   * Subscribing at module init is load-bearing, not tidiness. The topic
   * exchange DROPS a routing key with no bound queue and the queue is asserted
   * by the consumer; producer and consumer are both file-service, so the
   * consumer must exist before `FileProcessingManager` can publish the first
   * request (see the note at EventPattern.FILE_TRANSCRIBE_REQUESTED).
   */
  async onModuleInit(): Promise<void> {
    await this.rabbitMQService.subscribe(
      EventPattern.FILE_TRANSCRIBE_REQUESTED,
      async (data: unknown) => {
        await this.handleJob(data);
      },
    );
    this.logger.log('onModuleInit: subscribed to file.transcribe_requested');
  }

  /**
   * Never throws. A throw here is retried three times and then dead-lettered,
   * which for a provider outage means the same provider called four times and
   * four FAILED events on one file. The failure is recorded on the row instead,
   * where the user can actually see it.
   */
  async handleJob(data: unknown): Promise<void> {
    const parsed = transcribeJobSchema.safeParse(data);
    if (!parsed.success) {
      this.logger.error('handleJob: malformed file.transcribe_requested payload — dropping');
      return;
    }
    const { fileId, userId } = parsed.data;
    const hints = this.readHints(parsed.data.sttLanguageHint, parsed.data.sttContext);
    this.metrics.recordQueueWait(MediaJobKind.TRANSCRIPTION, parsed.data.timestamp, Date.now());

    const file = await this.filesRepository.findById(fileId);
    if (file === null) {
      this.logger.warn(`handleJob: fileId=${fileId} no longer exists`);
      this.publishFailed(fileId, userId, 'FILE_NOT_FOUND', 'The file row no longer exists.');
      return;
    }

    // Precedes metering on purpose: a redelivered job for a file that already
    // carries a transcript must not take a PAYG hold at all.
    if (this.hasTranscript(file)) {
      this.logger.log(
        `handleJob: fileId=${fileId} already transcribed (${String(file.extractedText?.length ?? 0)} chars) — skipping`,
      );
      return;
    }

    const candidates = await this.capabilityClient.findCapableModels();
    if (candidates.length === 0) {
      this.logger.warn(`handleJob: fileId=${fileId} — no audio-capable connector configured`);
      await this.recordFailure(file, TRANSCRIPTION_NO_CAPABLE_CONNECTOR_MESSAGE);
      this.publishFailed(
        fileId,
        userId,
        'NO_CAPABLE_CONNECTOR',
        TRANSCRIPTION_NO_CAPABLE_CONNECTOR_MESSAGE,
      );
      return;
    }

    await this.runTranscription(file, userId, candidates, hints);
  }

  /**
   * The audio-upload path: size guard, read, run the candidate loop, then the
   * ONE write for this row (transcript, or the reason there is none).
   */
  private async runTranscription(
    file: File,
    userId: string,
    candidates: TranscriptionCapability[],
    hints: SttHintInput = {},
  ): Promise<void> {
    const startedAt = Date.now();

    // Refused BEFORE any provider is contacted, because the cost is the
    // call, not the storage, and this guard is independent of which
    // candidate ends up handling the request.
    if (!this.isTranscribableSize(file)) {
      this.logger.warn(
        `runTranscription: refusing ${file.id} — ${String(file.sizeBytes)} bytes exceeds ` +
          `${String(this.maxAudioBytes)}`,
      );
      await this.recordFailure(file, TRANSCRIPTION_TOO_LARGE_MESSAGE);
      this.publishFailed(file.id, userId, 'AUDIO_TOO_LARGE', TRANSCRIPTION_TOO_LARGE_MESSAGE);
      return;
    }

    let base64: string;
    try {
      base64 = this.readAudioBase64(file);
    } catch (error: unknown) {
      const reason = error instanceof Error ? error.message : 'Unknown transcription error';
      this.logger.error(`runTranscription: fileId=${file.id} unreadable — ${reason}`);
      await this.recordFailure(file, `Audio transcription failed: ${reason}`);
      this.publishFailed(
        file.id,
        userId,
        this.classify(reason),
        `Audio transcription failed: ${reason}`,
      );
      return;
    }

    // A measured silent track is never sent: no hold, no provider call. Unmeasured fails open.
    const peakDb = await probePeakVolumeDb(base64);
    if (
      peakDb !== null &&
      isSilentPeak(peakDb, this.num(fileSettingsRegistry.settings.sttSilencePeakDb))
    ) {
      await this.recordSilence(file, userId, startedAt, peakDb);
      return;
    }

    const refusal = await this.trialGate.refusalFor(userId);
    if (refusal !== null) {
      // The stored value is the code: the app shows it in the reader's language.
      await this.recordFailure(file, refusal.code);
      this.publishFailed(file.id, userId, refusal.reasonCode, refusal.message);
      return;
    }

    // gpt-transcribe and gemini-transcribe-1 report no duration, and both are priced per second,
    // so the billed seconds are measured here. undefined (probe failed / no per-second candidate)
    // sizes the hold on the byte-derived worst case, never zero, and is never settled on it.
    const needsLength = candidates.some((candidate) =>
      isPerSecondPricedProvider(candidate.provider, candidate.model),
    );
    const audioSeconds = needsLength ? await probeAudioSeconds(base64) : undefined;
    const context: TranscriptionRequestContext = {
      fileId: file.id,
      userId,
      base64,
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes,
      ...(audioSeconds === undefined ? {} : { audioSeconds }),
    };
    const prepared = await this.withNormalizedAudio(context, needsLength);
    const outcome = await this.runWithAccuracy(
      prepared,
      candidates,
      hints,
      TRANSCRIPTION_INSTRUCTION,
    );
    if (outcome !== null) {
      this.metrics.recordTranscriptionJob(
        TranscriptionMetricSource.UPLOAD,
        outcome.status,
        Date.now() - startedAt,
      );
      await this.applyUploadOutcome(file, userId, outcome, startedAt);
    }
  }

  /** "No speech" for an upload no provider was asked about, so the event names none. */
  private async recordSilence(
    file: File,
    userId: string,
    startedAt: number,
    peakDb: number,
  ): Promise<void> {
    this.logger.log(
      `runTranscription: fileId=${file.id} silent track (max_volume=${String(peakDb)} dB) — NO_SPEECH, transcription skipped`,
    );
    await this.filesRepository.saveExtractionResult(file.id, {
      extractedText: TRANSCRIPT_NO_SPEECH_FILE_LINE,
      extractionError: null,
      status: FileIngestionStatus.COMPLETED,
    });
    const payload: FileTranscribeCompletedPayload = {
      fileId: file.id,
      userId,
      provider: '',
      model: '',
      characters: 0,
      durationMs: Date.now() - startedAt,
      timestamp: new Date().toISOString(),
    };
    void this.rabbitMQService.publish(EventPattern.FILE_TRANSCRIBE_COMPLETED, payload);
  }

  /** The single write + event for an audio upload, whichever way the loop ended. */
  private async applyUploadOutcome(
    file: File,
    userId: string,
    outcome: TranscriptionRunOutcome,
    startedAt: number,
  ): Promise<void> {
    const provider = outcome.capability.provider;
    if (outcome.status === TranscriptionAttemptStatus.COMPLETED) {
      await this.filesRepository.saveExtractionResult(file.id, {
        extractedText:
          outcome.transcript.length === 0 ? TRANSCRIPT_NO_SPEECH_FILE_LINE : outcome.transcript,
        extractionError: null,
        status: FileIngestionStatus.COMPLETED,
      });
      const durationMs = Date.now() - startedAt;
      const payload: FileTranscribeCompletedPayload = {
        fileId: file.id,
        userId,
        provider,
        model: outcome.model,
        characters: outcome.transcript.length,
        durationMs,
        timestamp: new Date().toISOString(),
      };
      void this.rabbitMQService.publish(EventPattern.FILE_TRANSCRIBE_COMPLETED, payload);
      this.logger.log(
        `runTranscription: fileId=${file.id} provider=${provider} model=${outcome.model} chars=${String(outcome.transcript.length)} durationMs=${String(durationMs)}`,
      );
      return;
    }
    if (outcome.status === TranscriptionAttemptStatus.CANCELLED) {
      // Unreachable for an audio upload (it passes no signal); nothing to write.
      this.logger.warn(`runTranscription: fileId=${file.id} cancelled — no write`);
      return;
    }
    if (outcome.status === TranscriptionAttemptStatus.REFUSED) {
      await this.recordFailure(file, outcome.reason);
      this.publishFailed(
        file.id,
        userId,
        outcome.reasonCode,
        outcome.reason,
        provider,
        outcome.model,
      );
      return;
    }
    // Already user-safe: the walk never hands back a raw transport message.
    await this.recordFailure(file, outcome.reason);
    this.publishFailed(
      file.id,
      userId,
      this.classify(outcome.reason),
      outcome.reason,
      provider,
      outcome.model,
    );
  }

  /**
   * Transcribes audio DERIVED from another upload — a video's audio track
   * (multimodal batch 7). Same candidate loop, same PAYG meter, charged to the
   * same uploader, but it never writes the row: `VideoProcessingManager` owns
   * the video row's single write. The request id carries the scope
   * (`transcription:${fileId}:video-audio:${provider}`), so a redelivered job
   * re-uses its hold and never collides with an audio upload's. Never throws.
   */
  async transcribeDerivedAudio(
    input: DerivedAudioTranscriptionInput,
  ): Promise<DerivedAudioTranscriptionOutcome> {
    if (input.sizeBytes > this.maxAudioBytes) {
      this.logger.warn(`transcribeDerivedAudio: fileId=${input.fileId} derived track too large`);
      return { status: DerivedTranscriptionStatus.FAILED, reason: TRANSCRIPTION_TOO_LARGE_MESSAGE };
    }
    if (input.signal?.aborted === true) {
      return { status: DerivedTranscriptionStatus.CANCELLED, holdReleased: false };
    }
    const refusal = await this.trialGate.refusalFor(input.userId);
    if (refusal !== null) {
      return { status: DerivedTranscriptionStatus.FAILED, reason: refusal.message };
    }
    const startedAt = Date.now();
    let candidates: TranscriptionCapability[];
    try {
      candidates = await this.capabilityClient.findCapableModels();
    } catch (error: unknown) {
      const reason = error instanceof Error ? error.message : 'capability lookup failed';
      return { status: DerivedTranscriptionStatus.FAILED, reason };
    }
    const outcome = await this.runWithAccuracy(
      {
        fileId: input.fileId,
        userId: input.userId,
        base64: input.audioBase64,
        mimeType: input.mimeType,
        sizeBytes: input.sizeBytes,
        audioSeconds: input.audioSeconds,
        requestScope: input.requestScope,
        instruction: input.instruction,
        signal: input.signal,
        needsSegments: true,
      },
      candidates,
      this.readHints(input.languageHint, input.context),
      input.instruction,
    );
    if (outcome === null) {
      return {
        status: DerivedTranscriptionStatus.FAILED,
        reason: TRANSCRIPTION_NO_CAPABLE_CONNECTOR_MESSAGE,
      };
    }
    this.metrics.recordTranscriptionJob(
      TranscriptionMetricSource.VIDEO_AUDIO,
      outcome.status,
      Date.now() - startedAt,
    );
    if (outcome.status === TranscriptionAttemptStatus.CANCELLED) {
      this.logger.warn(
        `transcribeDerivedAudio: fileId=${input.fileId} provider=${outcome.capability.provider} cancelled holdReleased=${String(outcome.holdReleased)}`,
      );
      return { status: DerivedTranscriptionStatus.CANCELLED, holdReleased: outcome.holdReleased };
    }
    if (outcome.status !== TranscriptionAttemptStatus.COMPLETED) {
      this.logger.warn(
        `transcribeDerivedAudio: fileId=${input.fileId} provider=${outcome.capability.provider} status=${outcome.status}`,
      );
      return { status: DerivedTranscriptionStatus.FAILED, reason: outcome.reason };
    }
    this.logger.log(
      `transcribeDerivedAudio: fileId=${input.fileId} provider=${outcome.capability.provider} model=${outcome.model} chars=${String(outcome.transcript.length)}`,
    );
    return {
      status: DerivedTranscriptionStatus.TRANSCRIBED,
      text: outcome.transcript,
      segments: outcome.result.segments ?? [],
      provider: outcome.capability.provider,
      model: outcome.model,
    };
  }

  /**
   * Walks `candidates` (already ranked by `selectTranscriptionCandidates`),
   * stopping at the first success. Returns null only for an empty list.
   * Never writes the row.
   *
   * What may happen after a failed call depends on WHY it failed
   * (`classifyTranscriptionFailure`):
   *  - MODEL_REJECTED (the modality 400, a 404): this model is wrong for
   *    audio, the provider processed nothing — try the next candidate, which
   *    may be another model of the SAME provider.
   *  - RATE_LIMITED (a transient 429): nothing was processed. One short
   *    backoff and one retry of the same model, once per JOB; after that the
   *    provider is skipped, never looped on.
   *  - QUOTA_EXHAUSTED (a 402, or OpenAI `insufficient_quota`) and
   *    KEY_REFUSED (401, 403): that key cannot be used. Skip the provider
   *    without retrying. When every provider answered one of these the
   *    outcome says `isEveryProviderRefused`.
   *  - EMPTY_RESPONSE (a 200 with no text, or reasoning-only parts): an
   *    answer, not an error. The same model is never asked again; ONE other
   *    model gives a second opinion. If it has no words either, or there is no
   *    other model to ask, the result is COMPLETED with '' (no speech).
   *  - INCOMPLETE_RESPONSE (a 200 cut off at MAX_TOKENS): the next candidate,
   *    no same-model retry — the same ceiling would cut at the same place.
   *  - TERMINAL (5xx, network, a SAFETY/RECITATION block): stop. It may have
   *    been processed, or another model would block it too.
   *
   * `TRANSCRIPTION_MAX_PROVIDER_CALLS` bounds the whole walk, retries
   * included. A PAYG refusal is a `REFUSED` result, not a throw, and ends the
   * walk: the next provider would only be refused again, or charged.
   */
  async runCandidates(
    context: TranscriptionRequestContext,
    candidates: TranscriptionCapability[],
  ): Promise<TranscriptionRunOutcome | null> {
    const measurable = this.measurableCandidates(context, candidates);
    const first = candidates.at(0);
    if (measurable.length === 0 && first !== undefined) {
      // Every vendor was a per-second one that reports no length: nobody was asked, nobody charged.
      return {
        status: TranscriptionAttemptStatus.FAILED,
        reason: TRANSCRIPTION_NO_USABLE_MODEL_MESSAGE,
        isPermanent: false,
        capability: first,
        model: this.effectiveModel(first),
        unusableCalls: [],
      };
    }
    return this.walkHeld(context, rankForSegments(measurable, context));
  }

  /**
   * Our own speech container takes no credit hold, so bought credit must not carry an ended trial to it (as
   * chat): it leaves the walk, and a walk left empty is refused. Platform-paid walks are refused earlier.
   */
  private async walkHeld(
    context: TranscriptionRequestContext,
    candidates: TranscriptionCapability[],
  ): Promise<TranscriptionRunOutcome | null> {
    const local = candidates.find((each) => each.provider === LOCAL_TRANSCRIPTION_PROVIDER);
    if (local === undefined || context.platformPaid === true) {
      return this.walkServing(context, candidates);
    }
    const refusal = await this.trialGate.unheldRefusalFor(context.userId);
    if (refusal === null) {
      return this.walkServing(context, candidates);
    }
    const held = candidates.filter((each) => each.provider !== LOCAL_TRANSCRIPTION_PROVIDER);
    if (held.length > 0) {
      return this.walkServing(context, held);
    }
    return {
      status: TranscriptionAttemptStatus.REFUSED,
      reasonCode:
        refusal.reasonCode === TranscriptionCreditRefusalCode.TRIAL_EXPIRED
          ? TranscriptionCreditRefusalCode.TRIAL_EXPIRED
          : TranscriptionCreditRefusalCode.CREDIT_CHECK_UNAVAILABLE,
      // Stored on the file as the code: the app shows it in the reader's language.
      reason: refusal.code,
      capability: local,
      model: this.effectiveModel(local),
      unusableCalls: [],
    };
  }

  /**
   * With the length unmeasured, a per-second vendor that reports no length of its own (gpt-transcribe)
   * is passed over: it could only be settled on the byte-derived worst case, and that sizes a hold,
   * never a charge. A token-priced vendor or LOCAL answers instead.
   */
  private measurableCandidates(
    context: TranscriptionRequestContext,
    candidates: TranscriptionCapability[],
  ): TranscriptionCapability[] {
    if (context.audioSeconds !== undefined) {
      return candidates;
    }
    const kept = candidates.filter((candidate) => {
      const model = this.effectiveModel(candidate);
      return (
        !isPerSecondPricedProvider(candidate.provider, model) ||
        reportsOwnAudioLength(candidate.provider, model)
      );
    });
    if (kept.length < candidates.length) {
      this.logger.warn(
        `runCandidates: fileId=${context.fileId} length unmeasured, skipped ${String(candidates.length - kept.length)} per-second vendor(s) that report no length (kept ${String(kept.length)})`,
      );
    }
    return kept;
  }

  private async walkServing(
    context: TranscriptionRequestContext,
    candidates: TranscriptionCapability[],
  ): Promise<TranscriptionRunOutcome | null> {
    const firstCandidate = candidates.at(0);
    if (firstCandidate === undefined) {
      this.logger.error(`runCandidates: fileId=${context.fileId} called with no candidates`);
      return null;
    }

    const walk: TranscriptionWalkState = {
      calls: 0,
      backoffUsed: false,
      wordless: null,
      blockedProviders: new Set<string>(),
      providerCalls: new Map<string, number>(),
      seen: new Set<TranscriptionFailureKind>(),
      unusable: [],
      last: firstCandidate,
      unpriced: null,
    };
    this.blockRecentlyRefused(candidates, walk);
    for (const capability of candidates) {
      if (this.isCallPointless(context)) {
        // The caller left, or no call could answer in time: nothing more is paid for.
        break;
      }
      if (this.isCancelled(context)) {
        // A cancel ends the walk: never a reason to try the next provider.
        return {
          status: TranscriptionAttemptStatus.CANCELLED,
          holdReleased: false,
          capability: walk.last,
          model: this.effectiveModel(walk.last),
          unusableCalls: walk.unusable,
        };
      }
      if (walk.blockedProviders.has(capability.provider)) {
        continue;
      }
      const outcome = await this.tryCandidate(context, capability, walk);
      if (outcome !== null) {
        return { ...outcome, unusableCalls: walk.unusable };
      }
    }
    if (walk.wordless !== null && this.onlyWordlessSeen(walk)) {
      return this.noWords(walk.wordless, walk);
    }
    if (walk.unpriced !== null) {
      // Nobody answered, and a vendor was passed over for having no price: that is the reason to give.
      return { ...walk.unpriced, unusableCalls: walk.unusable };
    }
    return {
      status: TranscriptionAttemptStatus.FAILED,
      reason: this.exhaustedReason(walk.seen),
      isPermanent: false,
      isEveryProviderRefused: this.isEveryProviderRefused(candidates, walk),
      capability: walk.last,
      model: this.effectiveModel(walk.last),
      unusableCalls: walk.unusable,
    };
  }

  /** No real failure stood between the wordless answer and a second opinion. */
  private onlyWordlessSeen(walk: TranscriptionWalkState): boolean {
    return [...walk.seen].every((kind) => kind === TranscriptionFailureKind.EMPTY_RESPONSE);
  }

  /** The answering call is the result, so it is not also listed among the calls that gave nothing. */
  private noWords(
    answer: NonNullable<TranscriptionWalkState['wordless']>,
    walk: TranscriptionWalkState,
  ): TranscriptionRunOutcome {
    return { ...answer, unusableCalls: walk.unusable.filter((c) => c.result !== answer.result) };
  }

  /**
   * A provider that refused moments ago starts the walk blocked, with the same failure kind, so the
   * caller gets the answer it would have got by calling it again.
   */
  private blockRecentlyRefused(
    candidates: readonly TranscriptionCapability[],
    walk: TranscriptionWalkState,
  ): void {
    for (const { provider } of candidates) {
      const refusal = this.refusedProviders.get(provider);
      if (refusal !== undefined && refusal.until > Date.now()) {
        walk.blockedProviders.add(provider);
        walk.seen.add(refusal.kind);
      }
    }
  }

  /** No candidate's provider will take another call until its key or its credit is fixed. */
  private isEveryProviderRefused(
    candidates: readonly TranscriptionCapability[],
    walk: TranscriptionWalkState,
  ): boolean {
    return (
      candidates.every(({ provider }) => walk.blockedProviders.has(provider)) &&
      [...walk.seen].every((kind) => this.isAccountRefusal(kind))
    );
  }

  private isAccountRefusal(kind: TranscriptionFailureKind): boolean {
    return (
      kind === TranscriptionFailureKind.QUOTA_EXHAUSTED ||
      kind === TranscriptionFailureKind.KEY_REFUSED
    );
  }

  /**
   * At most `TRANSCRIPTION_CALLS_PER_CANDIDATE` calls on one candidate: the
   * first, plus one retry (the job-wide 429 retry). Each call takes the next `providerAttempt`, so a retry is its own
   * hold under its own request id. Returns the final outcome, or null when the
   * walk should move to the next candidate.
   */
  private async tryCandidate(
    context: TranscriptionRequestContext,
    capability: TranscriptionCapability,
    walk: TranscriptionWalkState,
  ): Promise<TranscriptionCandidateOutcome | null> {
    const { provider } = capability;
    const model = this.effectiveModel(capability);
    for (
      let call = 0;
      call < this.num(fileSettingsRegistry.settings.sttCallsPerCandidate);
      call += 1
    ) {
      if (this.isCallPointless(context)) {
        return null;
      }
      if (
        walk.calls >=
        (context.maxProviderCalls ?? this.num(fileSettingsRegistry.settings.sttMaxProviderCalls))
      ) {
        this.logger.warn(
          `runCandidates: fileId=${context.fileId} stopping after ${String(walk.calls)} provider calls`,
        );
        return null;
      }
      walk.calls += 1;
      walk.last = capability;
      const providerAttempt = (walk.providerCalls.get(provider) ?? 0) + 1;
      walk.providerCalls.set(provider, providerAttempt);
      const trace: TranscriptionCallTrace = { unanswered: null };
      try {
        const outcome = await this.attemptCandidate(context, capability, providerAttempt, trace);
        this.metrics.recordTranscriptionAttempt(
          provider,
          this.attemptMetricOutcome(outcome.status),
        );
        await this.noteNoSpeech(context, walk, { provider, model }, outcome);
        if (outcome.status === TranscriptionAttemptStatus.CANCELLED && outcome.billed) {
          await this.noteUnusable(context, walk, {
            provider,
            model,
            reason: TranscriptionUnusableReason.CANCELLED,
            result: outcome.billed,
          });
        } else if (outcome.status === TranscriptionAttemptStatus.CANCELLED) {
          await this.noteUnanswered(context, walk, { provider, model }, trace);
        }
        if (outcome.status === TranscriptionAttemptStatus.REFUSED && outcome.isUnpriced === true) {
          // No hold was taken and no provider was called: the next vendor may be priced.
          walk.unpriced ??= { ...outcome, capability, model };
          walk.calls -= 1;
          this.logger.warn(
            `runCandidates: fileId=${context.fileId} provider=${provider} model=${model} has no price, trying the next vendor`,
          );
          return null;
        }
        return { ...outcome, capability, model };
      } catch (error: unknown) {
        const settled = await this.settleFailedCall(context, capability, walk, { trace, error });
        if (settled.retry) {
          continue;
        }
        return settled.outcome;
      }
    }
    return null;
  }

  /** The billed answer that held no words is the platform's cost, like any empty answer. */
  private async noteNoSpeech(
    context: TranscriptionRequestContext,
    walk: TranscriptionWalkState,
    target: TranscriptionCalledModel,
    outcome: TranscriptionAttemptOutcome,
  ): Promise<void> {
    if (outcome.status !== TranscriptionAttemptStatus.COMPLETED || !outcome.noSpeechBilled) {
      return;
    }
    this.logger.log(
      `runCandidates: fileId=${context.fileId} provider=${target.provider} model=${target.model} heard no speech (no words in the answer)`,
    );
    await this.noteUnusable(context, walk, {
      ...target,
      reason: TranscriptionUnusableReason.EMPTY,
      result: outcome.noSpeechBilled,
    });
  }

  /** Books a failed call, then says whether to retry this candidate, give up the job or walk on. */
  private async settleFailedCall(
    context: TranscriptionRequestContext,
    capability: TranscriptionCapability,
    walk: TranscriptionWalkState,
    failed: { trace: TranscriptionCallTrace; error: unknown },
  ): Promise<{ retry: boolean; outcome: TranscriptionCandidateOutcome | null }> {
    const { provider } = capability;
    const model = this.effectiveModel(capability);
    const { trace, error } = failed;
    if (error instanceof TranscriptionResponseError && error.billed !== undefined) {
      await this.noteUnusable(context, walk, {
        provider,
        model,
        reason: unusableReasonOf(error.issue),
        result: error.billed,
      });
    } else {
      await this.noteUnanswered(context, walk, { provider, model }, trace);
    }
    const raw = error instanceof Error ? error.message : 'Unknown transcription error';
    const kind = classifyTranscriptionFailure(error);
    this.metrics.recordTranscriptionAttempt(provider, this.failureMetricOutcome(kind));
    if (kind === TranscriptionFailureKind.TERMINAL) {
      this.logger.error(
        `runCandidates: fileId=${context.fileId} provider=${provider} model=${model} failed — ${raw}`,
      );
      const outcome: TranscriptionCandidateOutcome = {
        status: TranscriptionAttemptStatus.FAILED,
        reason: this.terminalReason(error),
        isPermanent: this.isPermanentBlock(error, walk),
        capability,
        model,
      };
      return { retry: false, outcome };
    }
    walk.seen.add(kind);
    if (kind === TranscriptionFailureKind.EMPTY_RESPONSE) {
      return this.settleWordless(context, capability, walk, error);
    }
    this.logger.warn(
      `runCandidates: fileId=${context.fileId} provider=${provider} model=${model} kind=${kind} — ${raw}`,
    );
    if (await this.retrySameCandidate(context, kind, walk)) {
      return { retry: true, outcome: null };
    }
    this.blockProvider(provider, kind, walk);
    return { retry: false, outcome: null };
  }

  /** The first wordless answer asks one other model; the second one ends the walk as "no speech". */
  private settleWordless(
    context: TranscriptionRequestContext,
    capability: TranscriptionCapability,
    walk: TranscriptionWalkState,
    error: unknown,
  ): { retry: boolean; outcome: TranscriptionCandidateOutcome | null } {
    const model = this.effectiveModel(capability);
    const billed = error instanceof TranscriptionResponseError ? error.billed : undefined;
    const answer: NonNullable<TranscriptionWalkState['wordless']> = {
      status: TranscriptionAttemptStatus.COMPLETED,
      transcript: '',
      result: billed ?? { text: '' },
      capability,
      model,
    };
    const isSecond = walk.wordless !== null;
    this.logger.log(
      `runCandidates: fileId=${context.fileId} provider=${capability.provider} model=${model} heard no words (${isSecond ? 'second opinion, no speech' : 'asking one other model'})`,
    );
    walk.wordless ??= answer;
    // The text is emptied only here: the billed object stays the one the cost ledger holds.
    return { retry: false, outcome: isSecond ? this.noWords(answer, walk) : null };
  }

  /** Out of this walk when the kind says so; a refused account also sits out the next minute. */
  private blockProvider(
    provider: string,
    kind: TranscriptionFailureKind,
    walk: TranscriptionWalkState,
  ): void {
    if (this.blocksProvider(kind)) {
      walk.blockedProviders.add(provider);
    }
    if (this.isAccountRefusal(kind)) {
      const until =
        Date.now() + this.num(fileSettingsRegistry.settings.sttRefusedProviderCooldownMs);
      this.refusedProviders.set(provider, { kind, until });
    }
  }

  /** A sent call that never answered: the platform's cost of it is the most it could have been. */
  private async noteUnanswered(
    context: TranscriptionRequestContext,
    walk: TranscriptionWalkState,
    target: TranscriptionCalledModel,
    trace: TranscriptionCallTrace,
  ): Promise<void> {
    if (trace.unanswered === null) {
      return;
    }
    const { reason, bound } = trace.unanswered;
    await this.noteUnusable(context, walk, { ...target, reason, result: bound, estimated: true });
  }

  /** No further paid call: whoever asked has left, or the time left is too short for an answer. */
  private isCallPointless(context: TranscriptionRequestContext): boolean {
    return (
      context.hasCallerLeft?.() === true ||
      !this.hasTimeFor(context, TRANSCRIBE_MIN_PROVIDER_CALL_MS)
    );
  }

  private hasTimeFor(context: TranscriptionRequestContext, neededMs: number): boolean {
    return context.deadlineAt === undefined || context.deadlineAt - Date.now() >= neededMs;
  }

  /**
   * One billed call with nothing to give. A platform-paid walk hands it to its caller, who books
   * it; on a user-metered walk the hold was released, so the platform books it here. Either way it
   * is recorded once, as it happens.
   */
  private async noteUnusable(
    context: TranscriptionRequestContext,
    walk: TranscriptionWalkState,
    call: TranscriptionUnusableCall,
  ): Promise<void> {
    walk.unusable.push(call);
    if (context.platformPaid === true) {
      return;
    }
    await this.costs.recordPlatformCost(context.surface ?? PaygSurface.TRANSCRIPTION, call, {
      sizeBytes: context.sizeBytes,
      ...(context.audioSeconds === undefined ? {} : { measuredSeconds: context.audioSeconds }),
    });
  }

  /**
   * A block repeats for the same audio, so it is permanent, unless a busy or out-of-quota provider
   * was skipped on the way: that one may read the audio next time.
   */
  private isPermanentBlock(error: unknown, walk: TranscriptionWalkState): boolean {
    return (
      error instanceof TranscriptionResponseError &&
      error.issue === TranscriptionResponseIssue.BLOCKED &&
      !walk.seen.has(TranscriptionFailureKind.RATE_LIMITED) &&
      ![...walk.seen].some((kind) => this.isAccountRefusal(kind))
    );
  }

  /** A call that returned: success, a credit refusal (no provider call) or a cancel. */
  private attemptMetricOutcome(status: TranscriptionAttemptStatus): TranscriptionMetricOutcome {
    if (status === TranscriptionAttemptStatus.COMPLETED) {
      return TranscriptionMetricOutcome.SUCCESS;
    }
    if (status === TranscriptionAttemptStatus.REFUSED) {
      return TranscriptionMetricOutcome.REFUSED;
    }
    return status === TranscriptionAttemptStatus.CANCELLED
      ? TranscriptionMetricOutcome.CANCELLED
      : TranscriptionMetricOutcome.FAILED;
  }

  /** A call that threw: an empty answer and a 429 are named, everything else is FAILED. */
  private failureMetricOutcome(kind: TranscriptionFailureKind): TranscriptionMetricOutcome {
    if (kind === TranscriptionFailureKind.EMPTY_RESPONSE) {
      return TranscriptionMetricOutcome.EMPTY;
    }
    return kind === TranscriptionFailureKind.RATE_LIMITED
      ? TranscriptionMetricOutcome.RATE_LIMITED
      : TranscriptionMetricOutcome.FAILED;
  }

  /**
   * Whether the SAME candidate gets one more call: the job's one backoff
   * retry after a transient 429, once per job, so the walk can never spin on
   * one model.
   */
  private async retrySameCandidate(
    context: TranscriptionRequestContext,
    kind: TranscriptionFailureKind,
    walk: TranscriptionWalkState,
  ): Promise<boolean> {
    if (
      kind === TranscriptionFailureKind.RATE_LIMITED &&
      !walk.backoffUsed &&
      this.hasTimeFor(context, this.backoffMs() + TRANSCRIBE_MIN_PROVIDER_CALL_MS)
    ) {
      walk.backoffUsed = true;
      await waitForTranscriptionBackoff(this.backoffMs());
      return true;
    }
    return false;
  }

  /**
   * A rate limit or an exhausted quota belongs to the KEY, so every model of
   * that provider is skipped. A refused model, an empty answer and a cut-off
   * answer belong to the MODEL, so the provider's next model still gets a turn.
   */
  private blocksProvider(kind: TranscriptionFailureKind): boolean {
    return kind === TranscriptionFailureKind.RATE_LIMITED || this.isAccountRefusal(kind);
  }

  /**
   * The user-facing reason when every candidate failed recoverably. Busy beats
   * the rest; then what the recording itself told us (nothing heard, or cut
   * off); then a key refused or out of credit; then a catalog that offered no
   * usable model.
   */
  private exhaustedReason(seen: ReadonlySet<TranscriptionFailureKind>): string {
    if (seen.has(TranscriptionFailureKind.RATE_LIMITED)) {
      return TRANSCRIPTION_PROVIDER_BUSY_MESSAGE;
    }
    if (seen.has(TranscriptionFailureKind.EMPTY_RESPONSE)) {
      return `Audio transcription failed: ${TRANSCRIPTION_EMPTY_TRANSCRIPT_ERROR}`;
    }
    if (seen.has(TranscriptionFailureKind.INCOMPLETE_RESPONSE)) {
      return TRANSCRIPTION_INCOMPLETE_MESSAGE;
    }
    return [...seen].some((kind) => this.isAccountRefusal(kind))
      ? TRANSCRIPTION_PROVIDER_UNAVAILABLE_MESSAGE
      : TRANSCRIPTION_NO_USABLE_MODEL_MESSAGE;
  }

  /**
   * A content-policy block is the provider's own finding about the recording,
   * so the user is told; any other raw reason is a transport string and stays
   * in the log.
   */
  private terminalReason(error: unknown): string {
    return error instanceof TranscriptionResponseError &&
      error.issue === TranscriptionResponseIssue.BLOCKED
      ? TRANSCRIPTION_CONTENT_BLOCKED_MESSAGE
      : TRANSCRIPTION_PROVIDER_FAILED_MESSAGE;
  }

  /**
   * One candidate, start to finish, inside a PAYG hold. THROWS on any
   * provider failure — an empty transcript included — after releasing the
   * hold, so `runCandidates` is the only place that decides whether a
   * failure is recoverable (fall through) or terminal. Returns `REFUSED` (no
   * provider call made) when the credit check says no, and `COMPLETED` with
   * the transcript once the hold is settled on measured units.
   */
  private async attemptCandidate(
    context: TranscriptionRequestContext,
    capability: TranscriptionCapability,
    providerAttempt: number,
    trace: TranscriptionCallTrace,
  ): Promise<TranscriptionAttemptOutcome> {
    const model = this.effectiveModel(capability);
    if (this.isCancelled(context)) {
      // Cancelled before the hold: nothing reserved, nothing called.
      return { status: TranscriptionAttemptStatus.CANCELLED, holdReleased: false };
    }
    const config = await this.capabilityClient.fetchConnectorConfig(capability.provider);
    const baseUrl = config.baseUrl ?? this.defaultBaseUrl(capability.provider);
    if (context.platformPaid === true) {
      return this.attemptPlatformPaid(context, capability, baseUrl, config.apiKey, model, trace);
    }

    // Charged to the UPLOADER — the job's userId — per attempt. The requestId
    // is per provider CALL (`providerAttempt`), so a second model or the 429
    // retry is a second, separate hold, never a reuse of a released one.
    const reservation = await this.meter.reserve({
      userId: context.userId,
      fileId: context.fileId,
      provider: capability.provider,
      model,
      sizeBytes: context.sizeBytes,
      providerAttempt,
      ...(context.surface === undefined ? {} : { surface: context.surface }),
      ...(context.audioSeconds === undefined ? {} : { audioSeconds: context.audioSeconds }),
      ...(context.requestScope === undefined ? {} : { requestScope: context.requestScope }),
    });
    if (reservation.status === TranscriptionReserveStatus.REFUSED) {
      // No provider call: a refused hold means nothing was spent.
      return {
        status: TranscriptionAttemptStatus.REFUSED,
        reasonCode: reservation.reasonCode,
        reason: reservation.reason,
        ...(reservation.isUnpriced === true ? { isUnpriced: true } : {}),
      };
    }
    const { meterHold } = reservation;
    if (this.isCancelled(context)) {
      // Cancelled while the hold was taken: nothing is sent, so nothing was billed.
      await this.meter.releaseCancelled(meterHold);
      return { status: TranscriptionAttemptStatus.CANCELLED, holdReleased: true };
    }

    let result: TranscriptionProviderResult | undefined;
    let transcript: string;
    try {
      result = await this.sendToProvider(
        capability.provider,
        baseUrl,
        config.apiKey,
        context,
        model,
        meterHold.hold.maxOutputTokens,
        trace,
      );
      // Trimmed HERE as well as in each adapter. Whitespace is what a provider
      // returns when it heard nothing, and a row holding three spaces would
      // pass every "has a transcript" check while telling the user nothing.
      transcript = result.text.trim();
      if (transcript.length === 0) {
        throw new TranscriptionResponseError(
          TranscriptionResponseIssue.EMPTY,
          TRANSCRIPTION_EMPTY_TRANSCRIPT_ERROR,
          result,
        );
      }
      // A text-only model's "I cannot process audio" is never a transcript: next model.
      if (isModelAudioRefusal(transcript)) {
        throw new TranscriptionResponseError(
          TranscriptionResponseIssue.REFUSAL,
          TRANSCRIPTION_REFUSAL_ERROR,
          result,
        );
      }
    } catch (error: unknown) {
      if (this.isCancelled(context)) {
        return this.cancelledMidCall(meterHold, result, error);
      }
      // The user got no transcript, so the hold goes back rather than being
      // settled — a provider error, a timeout and an empty answer alike.
      await this.meter.release(meterHold, error);
      throw error;
    }

    if (this.isCancelled(context)) {
      // The answer raced the cancel. The vendor answered and billed it, so the hold is finalized on what it
      // measured, never released (a Stop must not make a vendor call free). The user gets no transcript.
      await this.meter.finalize(meterHold, result);
      return { status: TranscriptionAttemptStatus.CANCELLED, holdReleased: false };
    }
    return this.settleHeard(context, meterHold, transcript, result);
  }

  /** Books a usable answer: words are charged, an answer with no words is not. */
  private async settleHeard(
    context: TranscriptionRequestContext,
    meterHold: TranscriptionMeterHold,
    transcript: string,
    result: TranscriptionProviderResult,
  ): Promise<TranscriptionAttemptOutcome> {
    if (await this.isNoSpeech(transcript, context)) {
      // An answer with no words is an empty answer: the hold goes back, and the walk ends here,
      // because another model would only be paid to invent words over the same sound.
      await this.meter.release(
        meterHold,
        new TranscriptionResponseError(
          TranscriptionResponseIssue.EMPTY,
          TRANSCRIPTION_EMPTY_TRANSCRIPT_ERROR,
          result,
        ),
      );
      return {
        status: TranscriptionAttemptStatus.COMPLETED,
        transcript: '',
        result: { ...result, text: '', segments: [], words: [] },
        noSpeechBilled: result,
      };
    }
    await this.meter.finalize(meterHold, result);
    return { status: TranscriptionAttemptStatus.COMPLETED, transcript, result };
  }

  /** Stamps, tags, or digits over faint audio are not speech; digits a voice said are. */
  async isNoSpeech(transcript: string, audio: TranscriptionAudioBytes): Promise<boolean> {
    return isNoSpeechTranscript(
      transcript,
      this.num(fileSettingsRegistry.settings.sttFaintAudioPeakDb),
      () => probePeakVolumeDb(audio.sourceBase64 ?? audio.base64),
    );
  }

  /**
   * A user cancel aborted the call, returned (not thrown) so the walk cannot read it as a provider failure.
   * A USABLE answer that had arrived was billed by the vendor, so its hold is FINALIZED on what it measured.
   * With no answer, or an unusable one (empty, cut off, refused), the hold is released as CANCELLED.
   */
  private async cancelledMidCall(
    meterHold: TranscriptionMeterHold,
    result: TranscriptionProviderResult | undefined,
    error: unknown,
  ): Promise<TranscriptionAttemptOutcome> {
    const unusable = error instanceof TranscriptionResponseError;
    if (!unusable && result !== undefined) {
      await this.meter.finalize(meterHold, result);
      return { status: TranscriptionAttemptStatus.CANCELLED, holdReleased: false };
    }
    // Nothing usable came back (no answer, or an empty, cut-off or refused one): the user pays nothing, and
    // an unusable answer the vendor billed is booked as the platform's cost.
    await this.meter.releaseCancelled(meterHold);
    const billed = result ?? (unusable ? error.billed : undefined);
    return {
      status: TranscriptionAttemptStatus.CANCELLED,
      holdReleased: true,
      ...(billed === undefined ? {} : { billed }),
    };
  }

  /**
   * ADR-221 — one candidate with NO user wallet hold: the platform pays (Live
   * Intelligence chunk transcription). The output ceiling is the same estimate a
   * hold would have requested, so a platform-paid call can never ask for more
   * than a billed one. An empty answer is a RESULT here (the chunk had no
   * speech), not a failure: retrying a silent six-second chunk on a second paid
   * model would spend money to hear the same silence. Any other provider error
   * throws exactly as the metered path does, so the walk classifies it.
   */
  private async attemptPlatformPaid(
    context: TranscriptionRequestContext,
    capability: TranscriptionCapability,
    baseUrl: string,
    apiKey: string,
    model: string,
    trace: TranscriptionCallTrace,
  ): Promise<TranscriptionAttemptOutcome> {
    const seconds = holdAudioSeconds(context.sizeBytes, context.audioSeconds);
    const result = await this.sendToProvider(
      capability.provider,
      baseUrl,
      apiKey,
      context,
      model,
      estimateTranscriptOutputTokens(seconds),
      trace,
    );
    const transcript = result.text.trim();
    // A text-only model's "I cannot process audio" is never a caption: next model.
    if (isModelAudioRefusal(transcript)) {
      throw new TranscriptionResponseError(
        TranscriptionResponseIssue.REFUSAL,
        TRANSCRIPTION_REFUSAL_ERROR,
        result,
      );
    }
    return { status: TranscriptionAttemptStatus.COMPLETED, transcript, result };
  }

  /**
   * The one place a request leaves for a provider, so a call with no outcome is noted here and
   * nowhere else: a failed connector lookup or credit check is not a provider call.
   */
  private async sendToProvider(
    provider: string,
    baseUrl: string,
    apiKey: string,
    context: TranscriptionRequestContext,
    model: string,
    maxOutputTokens: number,
    trace: TranscriptionCallTrace,
  ): Promise<TranscriptionProviderResult> {
    try {
      return await this.callProvider(provider, baseUrl, apiKey, context, model, maxOutputTokens);
    } catch (error: unknown) {
      const reason = unansweredReasonOf(error);
      if (reason !== null) {
        const seconds = this.boundAudioSeconds(context);
        const ceiling = Math.min(maxOutputTokens, estimateTranscriptOutputTokens(seconds));
        trace.unanswered = { reason, bound: unansweredUsageBound(seconds, ceiling) };
      }
      throw error;
    }
  }

  /** The audio an unanswered call was sent, in seconds. A chunk is never longer than the route allows. */
  private boundAudioSeconds(context: TranscriptionRequestContext): number {
    const seconds = holdAudioSeconds(context.sizeBytes, context.audioSeconds);
    return context.platformPaid === true
      ? Math.min(seconds, context.maxAudioSeconds ?? TRANSCRIBE_CHUNK_MAX_SECONDS)
      : seconds;
  }

  /** The language and background text a chunk caller sent, as the OpenAI-compatible form takes them. */
  private speechHints(context: TranscriptionRequestContext): OpenAiSpeechHints | undefined {
    const { speechLanguage, speechPrompt } = context;
    if (speechLanguage === undefined && speechPrompt === undefined) {
      return undefined;
    }
    return {
      ...(speechLanguage === undefined ? {} : { language: speechLanguage }),
      ...(speechPrompt === undefined ? {} : { prompt: speechPrompt }),
    };
  }

  /** The hints a job carries, cleaned. Off (or none sent) gives an empty object: the plain old instruction. */
  private readHints(rawLanguage: string | undefined, rawContext: string | undefined): SttHintInput {
    if (!this.flag(fileSettingsRegistry.settings.sttHintsEnabled)) {
      return {};
    }
    return {
      languageHint: normaliseLanguageHint(rawLanguage),
      context: cleanSttContext(
        rawContext,
        this.num(fileSettingsRegistry.settings.sttContextMaxChars),
      ),
    };
  }

  /**
   * One walk with the accuracy features: the instruction (rules, language, background), the
   * language-aware model order, then at most `recheckMaxPerJob` second listenings. With hints off the
   * walk is exactly the plain one. Never throws; a failed second listening keeps the first transcript.
   */
  async runWithAccuracy(
    context: TranscriptionRequestContext,
    candidates: TranscriptionCapability[],
    hints: SttHintInput,
    baseInstruction: string,
  ): Promise<TranscriptionRunOutcome | null> {
    if (!this.flag(fileSettingsRegistry.settings.sttHintsEnabled)) {
      const plain = await this.runCandidates(context, candidates);
      return plain === null ? null : this.maybeRecheck(context, plain, candidates, undefined);
    }
    const profile = resolveSttLanguageProfile(
      hints,
      this.text(fileSettingsRegistry.settings.sttHardLanguageSet),
    );
    const speechLanguage = isoLanguageOf(profile.tag);
    const enriched: TranscriptionRequestContext = {
      ...context,
      instruction: buildSttInstruction(baseInstruction, {
        languageHint: hints.languageHint,
        context: hints.context,
        profile,
      }),
      ...(speechLanguage === undefined ? {} : { speechLanguage }),
      ...(hints.context === undefined ? {} : { speechPrompt: hints.context }),
    };
    const ordered = await this.orderForLanguage(candidates, profile);
    const outcome = await this.runCandidates(enriched, ordered);
    return outcome === null ? null : this.maybeRecheck(enriched, outcome, ordered, profile);
  }

  /** The configured first model for this language in front of the normal walk; the walk itself when the catalogue cannot say. */
  private async orderForLanguage(
    candidates: TranscriptionCapability[],
    profile: SttLanguageProfile,
  ): Promise<TranscriptionCapability[]> {
    try {
      const picks = preferredModelsFor(profile, {
        hardModel: this.text(fileSettingsRegistry.settings.sttHardLanguageModel),
        easyModel: this.text(fileSettingsRegistry.settings.sttEasyLanguageModel),
      });
      const leading = candidates.slice(0, 1).filter((first) => !isInstructionFollower(first));
      const rest = candidates.slice(leading.length);
      return [
        ...leading,
        ...preferCandidates(await this.capabilityClient.findPreferredModels(picks), rest),
      ];
    } catch {
      return candidates;
    }
  }

  /**
   * A second listening for a transcript with risky parts. Runs only when enabled, the cap is above 0
   * and the risk score reaches the threshold. Each pass is one paid call under its own request id and
   * never retries. The correction replaces the transcript only if `acceptRecheck` allows it; every
   * other outcome (a refusal, an error, a rejected rewrite) keeps the first transcript.
   */
  /**
   * A transcript that carries timed segments is not re-listened to, with one exception: the plain
   * upload answered by gemini-transcribe-1, whose segments are only a view of its words.
   */
  private isTimedForRecheck(
    context: TranscriptionRequestContext,
    outcome: TranscriptionRunOutcome,
  ): boolean {
    if (outcome.status !== TranscriptionAttemptStatus.COMPLETED) {
      return false;
    }
    if ((outcome.result.segments?.length ?? 0) === 0) {
      return false;
    }
    return context.needsSegments === true || !this.isDedicatedGemini(outcome);
  }

  private isDedicatedGemini(outcome: { capability: TranscriptionCapability }): boolean {
    return (
      outcome.capability.provider === TRANSCRIPTION_PROVIDER_GEMINI &&
      !isInstructionFollower(outcome.capability)
    );
  }

  private async maybeRecheck(
    context: TranscriptionRequestContext,
    outcome: TranscriptionRunOutcome,
    candidates: TranscriptionCapability[],
    profile: SttLanguageProfile | undefined,
  ): Promise<TranscriptionRunOutcome> {
    const maxPasses = this.num(fileSettingsRegistry.settings.sttRecheckMaxPerJob);
    if (
      outcome.status !== TranscriptionAttemptStatus.COMPLETED ||
      outcome.transcript.length === 0 ||
      !this.flag(fileSettingsRegistry.settings.sttRecheckEnabled) ||
      maxPasses <= 0 ||
      this.isTimedForRecheck(context, outcome) ||
      context.platformPaid === true
    ) {
      return outcome;
    }
    const threshold = this.num(fileSettingsRegistry.settings.sttRiskThreshold);
    const options = { hintedPrimary: profile?.primary, sizeBytes: context.sizeBytes };
    let current: TranscriptionRunOutcome = outcome;
    for (let pass = 1; pass <= maxPasses; pass += 1) {
      if (current.status !== TranscriptionAttemptStatus.COMPLETED) {
        break;
      }
      const risk = assessTranscriptRisk(current.transcript, options);
      if (risk.score < threshold) {
        break;
      }
      const next = await this.recheckOnce(context, current, candidates, risk, pass, options);
      if (next === null) {
        break;
      }
      current = next;
    }
    return current;
  }

  private async recheckOnce(
    context: TranscriptionRequestContext,
    current: Extract<TranscriptionRunOutcome, { status: TranscriptionAttemptStatus.COMPLETED }>,
    candidates: TranscriptionCapability[],
    risk: ReturnType<typeof assessTranscriptRisk>,
    pass: number,
    options: { hintedPrimary: string | undefined },
  ): Promise<TranscriptionRunOutcome | null> {
    try {
      const recheckModel = this.text(fileSettingsRegistry.settings.sttRecheckModel);
      const preferred = await this.capabilityClient
        .findPreferredModels([{ provider: 'GEMINI', model: recheckModel }])
        .catch(() => [] as TranscriptionCapability[]);
      const capability = pickRecheckCapability(
        preferCandidates(preferred, candidates).filter(isInstructionFollower),
        current.capability,
        recheckModel,
      );
      const instruction =
        capability === undefined
          ? undefined
          : buildRecheckInstruction(
              context.instruction ?? TRANSCRIPTION_INSTRUCTION,
              current.transcript,
              risk.riskyTokens,
            );
      if (capability === undefined || instruction === undefined) {
        return null;
      }
      const second = await this.runCandidates(
        {
          ...context,
          instruction,
          requestScope: `${context.requestScope ?? 'stt'}-recheck${String(pass)}`,
          maxProviderCalls: 1,
          // The draft is the only text in this call; the background is not sent twice.
          speechPrompt: undefined,
        },
        [capability],
      );
      if (
        second?.status !== TranscriptionAttemptStatus.COMPLETED ||
        second.transcript.length === 0
      ) {
        this.logger.log(
          `recheck: fileId=${context.fileId} pass=${String(pass)} kept the first transcript (no usable answer)`,
        );
        return null;
      }
      const verdict = acceptRecheck(current.transcript, second.transcript, risk, options);
      this.logger.log(
        `recheck: fileId=${context.fileId} pass=${String(pass)} score=${risk.score.toFixed(2)} ${verdict.accepted ? 'accepted' : `kept the first transcript (${verdict.reason})`}`,
      );
      return verdict.accepted
        ? {
            ...second,
            transcript: verdict.text,
            unusableCalls: [...current.unusableCalls, ...second.unusableCalls],
          }
        : null;
    } catch (error: unknown) {
      this.logger.warn(
        `recheck: fileId=${context.fileId} pass=${String(pass)} failed (${error instanceof Error ? error.name : 'unknown'}) — the first transcript is kept`,
      );
      return null;
    }
  }

  /**
   * A voice note re-encoded as 16 kHz mono with even loudness, or the same context when the setting is
   * off or ffmpeg could not do it. The size and seconds the hold uses stay the ORIGINAL file's, so the
   * hold can only be larger than the converted bytes, never smaller.
   */
  private async withNormalizedAudio(
    context: TranscriptionRequestContext,
    needsLength: boolean,
  ): Promise<TranscriptionRequestContext> {
    if (!this.flag(fileSettingsRegistry.settings.sttNormalizeAudio)) {
      return context;
    }
    const converted = await normalizeSpeechBytes(context.base64, this.maxAudioBytes);
    if (converted === null) {
      return context;
    }
    const sent = {
      ...context,
      base64: converted.base64,
      mimeType: converted.mimeType,
      sourceBase64: context.base64,
    };
    if (context.audioSeconds !== undefined || !needsLength) {
      return sent;
    }
    // The first probe could not read the original: the converted audio is what is sent, so read that.
    const seconds = await probeAudioSeconds(converted.base64);
    return seconds === undefined ? sent : { ...sent, audioSeconds: seconds };
  }

  private backoffMs(): number {
    return this.num(fileSettingsRegistry.settings.sttRateLimitBackoffMs);
  }

  private providerTimeoutSetting(): number {
    return this.num(fileSettingsRegistry.settings.sttProviderTimeoutMs);
  }

  /** What is left of the caller's patience, never more than the provider timeout. */
  private providerTimeoutMs(deadlineAt: number): number {
    return Math.max(1, Math.min(this.providerTimeoutSetting(), deadlineAt - Date.now()));
  }

  /** The caller's remaining patience, or an admin-changed timeout; undefined = the adapter default. */
  private requestedTimeoutMs(deadlineAt: number | undefined): number | undefined {
    if (deadlineAt !== undefined) {
      return this.providerTimeoutMs(deadlineAt);
    }
    const setting = this.providerTimeoutSetting();
    return setting === TRANSCRIPTION_PROVIDER_TIMEOUT_MS ? undefined : setting;
  }

  private callGemini(
    baseUrl: string,
    apiKey: string,
    context: TranscriptionRequestContext,
    model: string,
    maxOutputTokens: number,
  ): Promise<TranscriptionProviderResult> {
    const { base64, mimeType, instruction, signal, deadlineAt } = context;
    // The GRANTED ceiling from the hold, never the requested one (rule 37 item 2).
    // Every argument is named: an undefined one takes the adapter's default, and no spread can move
    // the instruction into the address position.
    return transcribeWithGemini(
      baseUrl,
      apiKey,
      base64,
      mimeType,
      model,
      maxOutputTokens,
      instruction,
      signal,
      this.requestedTimeoutMs(deadlineAt),
    );
  }

  private callGeminiTranscribe(
    baseUrl: string,
    apiKey: string,
    context: TranscriptionRequestContext,
    model: string,
  ): Promise<TranscriptionProviderResult> {
    const { base64, mimeType, signal, deadlineAt } = context;
    return transcribeWithGeminiTranscribe(
      baseUrl,
      apiKey,
      base64,
      mimeType,
      model,
      signal,
      this.requestedTimeoutMs(deadlineAt),
    );
  }

  private callOpenAiCompatible(
    baseUrl: string,
    apiKey: string,
    context: TranscriptionRequestContext,
    model: string,
    wordTimes: boolean,
  ): Promise<TranscriptionProviderResult> {
    const { base64, mimeType, signal, deadlineAt } = context;
    // Named, not spread: an undefined signal or timeout takes the adapter's default.
    return transcribeWithOpenAi(
      baseUrl,
      apiKey,
      base64,
      mimeType,
      model,
      signal,
      this.requestedTimeoutMs(deadlineAt),
      wordTimes ? { ...this.speechHints(context), wordTimes } : this.speechHints(context),
    );
  }

  private async callProvider(
    provider: string,
    baseUrl: string,
    apiKey: string,
    context: TranscriptionRequestContext,
    model: string,
    maxOutputTokens: number,
  ): Promise<TranscriptionProviderResult> {
    if (provider === TRANSCRIPTION_PROVIDER_GEMINI) {
      return stripGeminiModelsPrefix(model).toLowerCase() === GEMINI_DEDICATED_TRANSCRIPTION_MODEL
        ? this.callGeminiTranscribe(baseUrl, apiKey, context, model)
        : this.callGemini(baseUrl, apiKey, context, model, maxOutputTokens);
    }
    if (provider === TRANSCRIPTION_PROVIDER_GROQ) {
      return this.callOpenAiCompatible(baseUrl, apiKey, context, model, true);
    }
    if (provider === 'OPENAI' || provider === LOCAL_TRANSCRIPTION_PROVIDER) {
      // LOCAL is the same OpenAI-compatible endpoint on the free container.
      return this.callOpenAiCompatible(baseUrl, apiKey, context, model, false);
    }
    // Unreachable while the capability client filters on
    // TRANSCRIPTION_PROVIDER_PRIORITY; kept so adding a provider there without
    // an adapter fails loudly instead of returning an empty transcript.
    throw new Error(`No transcription adapter for provider ${provider}`);
  }

  /**
   * The bytes actually uploaded. `files.content` is base64 of the original
   * upload — NOT extracted text — so it is used as-is; the on-disk copy is the
   * fallback for a row stored before the column existed.
   */
  /**
   * Whether this file is small enough to be worth sending to a provider.
   *
   * Byte count, not duration — measuring duration means decoding every
   * container format we accept, which is a real dependency for a guard whose
   * job is to refuse obvious abuse. Bytes are the honest approximation until
   * that is worth doing, and they are the number we already have.
   */
  private isTranscribableSize(file: File): boolean {
    return file.sizeBytes <= this.maxAudioBytes;
  }

  private readAudioBase64(file: File): string {
    if (typeof file.content === 'string' && file.content.length > 0) {
      return file.content;
    }
    try {
      return readFile(file.storagePath).toString('base64');
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'unreadable';
      throw new Error(`The stored audio could not be read (${message}).`);
    }
  }

  /**
   * OpenAI's snapshot rows are chat deployments, so the routed modelKey names
   * something that cannot transcribe. The lookup proves OpenAI is configured;
   * the transcription endpoint's own model is named by constant (gpt-transcribe).
   */
  private effectiveModel(capability: TranscriptionCapability): string {
    if (capability.provider === LOCAL_TRANSCRIPTION_PROVIDER) {
      return LOCAL_TRANSCRIPTION_MODEL;
    }
    return capability.provider === 'OPENAI' ? openAiTranscriptionModel() : capability.model;
  }

  /**
   * Whether the caller's cancel signal has fired. A method, not an inline
   * check, because the signal flips across awaits and an inline read would be
   * narrowed away by the compiler after the first one.
   */
  private isCancelled(context: TranscriptionRequestContext): boolean {
    return context.signal?.aborted === true;
  }

  private defaultBaseUrl(provider: string): string {
    if (provider === TRANSCRIPTION_PROVIDER_GROQ) {
      return GROQ_TRANSCRIPTION_DEFAULT_BASE_URL;
    }
    return provider === 'OPENAI'
      ? OPENAI_TRANSCRIPTION_DEFAULT_BASE_URL
      : GEMINI_TRANSCRIPTION_DEFAULT_BASE_URL;
  }

  /**
   * A row counts as transcribed only when it carries text that is not the
   * `[Audio file: …]` placeholder. Comparing against the prefix rather than
   * against emptiness is what stops the job re-running forever on a file whose
   * only content is that placeholder — and stops it overwriting a real
   * transcript if the request is redelivered.
   */
  private hasTranscript(file: File): boolean {
    const text = file.extractedText;
    if (typeof text !== 'string') {
      return false;
    }
    const trimmed = text.trim();
    return trimmed.length > 0 && !trimmed.startsWith(AUDIO_PLACEHOLDER_PREFIX);
  }

  /** Records the reason WITHOUT touching the text the row already serves. */
  private async recordFailure(file: File, reason: string): Promise<void> {
    await this.filesRepository.saveExtractionResult(file.id, {
      extractedText: file.extractedText,
      extractionError: reason,
      status: FileIngestionStatus.COMPLETED,
    });
  }

  private classify(reason: string): FileTranscribeFailureReasonCode {
    if (reason.includes('empty transcript')) {
      return 'EMPTY_TRANSCRIPT';
    }
    return reason.includes('could not be read') ? 'AUDIO_UNREADABLE' : 'PROVIDER_ERROR';
  }

  private publishFailed(
    fileId: string,
    userId: string,
    reasonCode: FileTranscribeFailureReasonCode,
    reason: string,
    provider?: string,
    model?: string,
  ): void {
    const payload: FileTranscribeFailedPayload = {
      fileId,
      userId,
      reason,
      reasonCode,
      provider,
      model,
      timestamp: new Date().toISOString(),
    };
    void this.rabbitMQService.publish(EventPattern.FILE_TRANSCRIBE_FAILED, payload);
  }

  /** Exported shape of the job this manager consumes, for the producer side. */
  static buildRequest(
    file: FileRow,
    hints?: SttHintInput,
  ): FileTranscribeRequestedPayload & SttHintFields {
    return {
      ...sttHintFields(hints),
      fileId: file.id,
      userId: file.userId,
      filename: file.filename,
      mimeType: file.mimeType,
      timestamp: new Date().toISOString(),
    };
  }
}
