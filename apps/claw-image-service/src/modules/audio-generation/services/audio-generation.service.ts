import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';

import {
  AUDIO_AUTO_MODEL,
  AUDIO_DEFAULT_MODELS,
  AUDIO_PROVIDER_AUTO,
  AUDIO_PROVIDER_CONNECTORS,
  AUDIO_PROVIDER_GEMINI,
} from '../../../common/constants';
import { AudioFailureCode } from '../../../common/enums';
import {
  PLAN_LIMIT_FAILURE_CODE,
  PLAN_LIMIT_FAILURE_MESSAGE,
} from '../../../common/constants/plan-limit.constants';
import { BusinessException, EntityNotFoundException } from '../../../common/errors';
import type { StoredFileRef } from '../../../common/types';
import { AudioGenerationStatus, AudioKind } from '../../../generated/prisma';
import { CONTENT_SAFETY_PORT } from '../../content-safety/constants/content-safety.constants';
import {
  ContentSafetyNoAnswerPolicy,
  ContentSafetySurface,
} from '../../content-safety/enums/content-safety.enums';
import type { ContentSafetyPort } from '../../content-safety/types/content-safety.types';
import { ImagePlanGateManager } from '../../image-generation/managers/image-plan-gate.manager';
import { type GenerateAudioDto } from '../dto/generate-audio.dto';
import { audioFailureMessage } from '../constants/audio-failure.constants';
import {
  AUDIO_CHAIN_MAX_HOPS,
  AUDIO_CREDIT_FAILURE_MESSAGE,
  AUDIO_DEFAULT_FORMAT,
} from '../constants/audio-generation.constants';
import { AudioExecutionManager } from '../managers/audio-execution.manager';
import { AudioSettingsService } from './audio-settings.service';
import { AudioGenerationRepository } from '../repositories/audio-generation.repository';
import type {
  AudioGenerationRecord,
  AudioGenerationView,
  AudioGenerationWithLatest,
  AudioInternalView,
  AudioOptionFields,
  CreateAudioGenerationData,
  ExecuteAudioResult,
} from '../types/audio-generation.types';
import { vendorVoiceFor } from '../utilities/audio-speech-chain.utility';
import { isAudioCancelledError } from '../utilities/audio-cancel.utility';
import { audioFailureCodeOf } from '../utilities/audio-provider-error.utility';
import { toAudioInternalView, toAudioView } from '../utilities/audio-view.utility';

@Injectable()
export class AudioGenerationService {
  private readonly logger = new Logger(AudioGenerationService.name);

  constructor(
    private readonly repository: AudioGenerationRepository,
    private readonly execution: AudioExecutionManager,
    private readonly planGate: ImagePlanGateManager,
    private readonly settings: AudioSettingsService,
    // The content gate (rule 78, item 10): refuses before any row, hold or vendor call.
    @Inject(CONTENT_SAFETY_PORT) private readonly safety: ContentSafetyPort,
  ) {}

  /**
   * Accepts an audio request and returns at once: the job runs in the background and
   * the caller polls. The plan gate runs before a row is written, before any PAYG hold
   * and before any provider is dialled (the media features gate, ADR-122).
   */
  async enqueueGeneration(dto: GenerateAudioDto): Promise<AudioGenerationRecord> {
    const kind = dto.kind === 'MUSIC' ? AudioKind.MUSIC : AudioKind.SPEECH;
    const target = this.resolveTarget(dto, kind);
    if (!AUDIO_PROVIDER_CONNECTORS.has(target.provider) || target.model === undefined) {
      throw new BusinessException(
        `Unsupported audio provider for ${kind}: ${dto.provider}`,
        'UNSUPPORTED_AUDIO_PROVIDER',
        HttpStatus.BAD_REQUEST,
      );
    }
    this.assertAllowed(dto, kind);
    await this.planGate.assertCanGenerate(dto.userId);
    await this.assertContentAllowed(dto.userId, kind, [dto.prompt, dto.style]);
    const row = await this.repository.create(
      this.toCreateData(dto, kind, target.provider, target.model),
    );
    this.logger.log(
      `enqueueGeneration: id=${row.id} kind=${row.kind} provider=${row.provider} model=${row.model} characters=${String(row.prompt.length)}`,
    );
    this.runInBackground(row);
    return row;
  }

  /**
   * The provider and model a request runs on. Speech with AUDIO_AUTO walks the voice list (the model
   * is the word `auto`). Music asked for through AUDIO_AUTO, or with no model, runs on the seeded
   * first music model, so a caller that knows no model still gets the best one.
   */
  private resolveTarget(
    dto: GenerateAudioDto,
    kind: AudioKind,
  ): { provider: string; model: string | undefined } {
    const named = dto.model === AUDIO_AUTO_MODEL ? undefined : dto.model;
    if (kind === AudioKind.MUSIC) {
      const provider = dto.provider === AUDIO_PROVIDER_AUTO ? AUDIO_PROVIDER_GEMINI : dto.provider;
      // Only Gemini makes music: any other provider has no music model.
      return {
        provider,
        model:
          provider === AUDIO_PROVIDER_GEMINI
            ? (named ?? this.settings.musicFirstModel())
            : undefined,
      };
    }
    if (dto.provider === AUDIO_PROVIDER_AUTO) {
      return { provider: dto.provider, model: AUDIO_AUTO_MODEL };
    }
    return {
      provider: dto.provider,
      model: named ?? AUDIO_DEFAULT_MODELS.get(`${kind}:${dto.provider}`),
    };
  }

  /**
   * The content check for a voice or a song: the words to speak or the music brief, and the style. A
   * request the judge cannot answer for is refused, as a video is ("try again shortly", nothing charged).
   */
  private async assertContentAllowed(
    userId: string,
    kind: AudioKind,
    texts: ReadonlyArray<string | null | undefined>,
    requestId?: string,
  ): Promise<void> {
    await this.safety.assertAllowed({
      surface: kind === AudioKind.MUSIC ? ContentSafetySurface.MUSIC : ContentSafetySurface.SPEECH,
      userId,
      requestId,
      texts: texts.filter((text): text is string => typeof text === 'string' && text.length > 0),
      onNoAnswer: ContentSafetyNoAnswerPolicy.REFUSE,
    });
  }

  /** The switches and the text limits, all registry settings (rule 76). */
  private assertAllowed(dto: GenerateAudioDto, kind: AudioKind): void {
    if (!this.settings.isEnabled(kind)) {
      throw new BusinessException(
        'Audio generation is switched off',
        'AUDIO_DISABLED',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    if (dto.prompt.length > this.settings.maxLetters(kind)) {
      throw new BusinessException(
        `The text is longer than ${String(this.settings.maxLetters(kind))} letters`,
        'AUDIO_TEXT_TOO_LONG',
        HttpStatus.BAD_REQUEST,
      );
    }
    if ((dto.style?.length ?? 0) > this.settings.styleMaxLetters(kind)) {
      throw new BusinessException(
        `The style is longer than ${String(this.settings.styleMaxLetters(kind))} letters`,
        'AUDIO_STYLE_TOO_LONG',
        HttpStatus.BAD_REQUEST,
      );
    }
  }

  private toCreateData(
    dto: GenerateAudioDto,
    kind: AudioKind,
    provider: string,
    model: string,
  ): CreateAudioGenerationData {
    const isSpeech = kind === AudioKind.SPEECH;
    return {
      ...this.optionsOf(dto, isSpeech),
      userId: dto.userId,
      workspaceId: dto.workspaceId ?? null,
      threadId: dto.threadId ?? null,
      messageId: dto.messageId ?? null,
      kind,
      prompt: dto.prompt,
      provider,
      model,
      voice: isSpeech ? this.pickedVoice(dto, provider, model) : null,
      format: dto.format ?? AUDIO_DEFAULT_FORMAT,
    };
  }

  /** Language and speed belong to speech, the instrumental choice to music; style to both. */
  private optionsOf(dto: GenerateAudioDto, isSpeech: boolean): AudioOptionFields {
    return {
      language: isSpeech ? (dto.language ?? null) : null,
      speed: isSpeech ? (dto.speed ?? null) : null,
      style: dto.style ?? null,
      instrumental: !isSpeech && dto.instrumental === true,
    };
  }

  /**
   * The voice the user picked, kept. With AUDIO_AUTO it is stored as asked and each vendor of the list
   * takes it only if it is one of that vendor's voices. With one vendor, a model-written voice like
   * "calm" is not a provider voice, so the vendor's default speaks.
   */
  private pickedVoice(dto: GenerateAudioDto, provider: string, model: string): string | null {
    return provider === AUDIO_PROVIDER_AUTO
      ? (dto.voice ?? null)
      : vendorVoiceFor(provider, model, dto.voice ?? null);
  }

  /** The service-to-service view chat-service polls. */
  async getInternalById(id: string): Promise<AudioInternalView> {
    const row = await this.repository.findById(id);
    if (row === null) {
      throw new EntityNotFoundException('Audio generation', id);
    }
    return toAudioInternalView(row);
  }

  /** Owner only; carries `latest`, the head of the retry chain. A stranger gets the 404. */
  async getWithLatestForUser(id: string, userId: string): Promise<AudioGenerationWithLatest> {
    const row = await this.requireOwned(id, userId);
    const head = await this.headOf(row);
    const latest: AudioGenerationView = toAudioView(head);
    return { ...toAudioView(row), latest };
  }

  /** Owner only. The file of the row that delivered: a fallback or a retry may have made it. */
  async getStoredFileForUser(id: string, userId: string): Promise<StoredFileRef> {
    const head = await this.headOf(await this.requireOwned(id, userId));
    const isDone = head.status === AudioGenerationStatus.COMPLETED;
    return { fileId: isDone ? (head.assets.at(0)?.storageKey ?? null) : null };
  }

  /** Idempotent: 200 with the row's status after the call. */
  async cancelGenerationForUser(
    id: string,
    userId: string,
  ): Promise<{ id: string; status: AudioGenerationStatus; cancelled: boolean }> {
    await this.requireOwned(id, userId);
    const cancelled = await this.repository.cancelIfActive(id);
    const fresh = await this.requireOwned(id, userId);
    this.logger.log(
      `cancelGeneration: id=${id} cancelled=${String(cancelled)} status=${fresh.status}`,
    );
    return { id, status: fresh.status, cancelled };
  }

  /** Re-runs a failed, timed-out or cancelled generation as a successor row. */
  async retryGenerationForUser(id: string, userId: string): Promise<AudioGenerationRecord> {
    const row = await this.requireOwned(id, userId);
    const retryable: AudioGenerationStatus[] = [
      AudioGenerationStatus.FAILED,
      AudioGenerationStatus.TIMED_OUT,
      AudioGenerationStatus.CANCELLED,
    ];
    if (!retryable.includes(row.status) || row.supersededById !== null) {
      throw new BusinessException(
        'Only the latest failed or cancelled audio can be retried',
        'AUDIO_NOT_RETRYABLE',
        HttpStatus.CONFLICT,
      );
    }
    await this.planGate.assertCanGenerate(userId);
    await this.assertContentAllowed(userId, row.kind, [row.prompt, row.style], row.id);
    const successor = await this.repository.createSuccessor(row.id, this.copyOf(row));
    this.runInBackground(successor);
    return successor;
  }

  async linkAssistantMessage(
    id: string,
    userId: string,
    assistantMessageId: string,
  ): Promise<number> {
    return this.repository.linkAssistantMessage(id, userId, assistantMessageId);
  }

  /** The last row of the supersession chain that belongs to the same owner. */
  private async headOf(row: AudioGenerationRecord): Promise<AudioGenerationRecord> {
    let head = row;
    for (let hop = 0; hop < AUDIO_CHAIN_MAX_HOPS && head.supersededById !== null; hop += 1) {
      const next = await this.repository.findById(head.supersededById);
      if (next?.userId !== row.userId) {
        break;
      }
      head = next;
    }
    return head;
  }

  private async requireOwned(id: string, userId: string): Promise<AudioGenerationRecord> {
    const row = await this.repository.findById(id);
    if (row?.userId !== userId) {
      throw new EntityNotFoundException('Audio generation', id);
    }
    return row;
  }

  private copyOf(row: AudioGenerationRecord): CreateAudioGenerationData {
    return {
      userId: row.userId,
      workspaceId: row.workspaceId,
      threadId: row.threadId,
      messageId: row.messageId,
      kind: row.kind,
      prompt: row.prompt,
      provider: row.provider,
      model: row.model,
      voice: row.voice,
      language: row.language,
      speed: row.speed,
      style: row.style,
      instrumental: row.instrumental,
      format: row.format,
    };
  }

  /**
   * Fire-and-forget with a catch: an unhandled rejection in a background job would take
   * the whole process down, and every other user's job with it. Anything that escapes
   * `processJob` is logged and the row is failed so its spinner ends.
   */
  private runInBackground(row: AudioGenerationRecord): void {
    this.processJob(row).catch((error: unknown) => {
      const detail = error instanceof Error ? error.message : 'unknown error';
      this.logger.error(`runInBackground: id=${row.id} escaped the job — ${detail}`);
      void this.repository
        .fail(
          row.id,
          AudioGenerationStatus.FAILED,
          AudioFailureCode.PROVIDER_FAILURE,
          audioFailureMessage(AudioFailureCode.PROVIDER_FAILURE),
        )
        .catch(() => null);
    });
  }

  /**
   * One attempt. Every path that ends without delivering the audio gives the hold back: a failure
   * inside `execute` releases its own hold, and a failure to write the row afterwards releases the
   * hold of the audio that was made but never handed over.
   */
  private async processJob(row: AudioGenerationRecord): Promise<void> {
    if (!(await this.repository.markRunning(row.id))) {
      return;
    }
    const result = await this.runExecution(row);
    if (result === null || !(await this.persistOutput(row, result))) {
      return;
    }
    await this.execution.settle(result.settlement);
    this.logger.log(
      `processJob: id=${row.id} COMPLETED fileId=${result.fileId} answeredBy=${result.answered.provider}/${result.answered.model}`,
    );
  }

  /** The audio of one row, or null after a failure (recorded) or a cancel; the hold is already released. */
  private async runExecution(row: AudioGenerationRecord): Promise<ExecuteAudioResult | null> {
    try {
      return await this.execution.execute({
        generationId: row.id,
        requestId: `audio:${row.id}`,
        userId: row.userId,
        kind: row.kind,
        provider: row.provider,
        model: row.model,
        prompt: row.prompt,
        voice: row.voice ?? '',
        format: row.format,
        language: row.language,
        speed: row.speed,
        style: row.style,
        instrumental: row.instrumental,
        isCancelled: () => this.repository.isCancelled(row.id),
        onHoldReserved: (reservationId) => this.repository.setReservation(row.id, reservationId),
      });
    } catch (error: unknown) {
      if (!isAudioCancelledError(error)) {
        await this.recordFailure(row, error);
      }
      return null;
    }
  }

  /** True when the row now holds the audio; false (hold released) when a cancel won or the write failed. */
  private async persistOutput(
    row: AudioGenerationRecord,
    result: ExecuteAudioResult,
  ): Promise<boolean> {
    try {
      await this.repository.addOutputAsset({
        generationId: row.id,
        storageKey: result.fileId,
        mimeType: result.mimeType,
        sizeBytes: result.sizeBytes,
        durationSeconds: result.durationSeconds,
      });
      if (await this.repository.complete(row.id, result.latencyMs, result.answered)) {
        return true;
      }
      // A cancel won the race after the audio was made and stored: the vendor billed it, so it is settled, not released.
      await this.execution.settle(result.settlement);
      return false;
    } catch (error: unknown) {
      await this.execution.releaseUnpersisted(result.settlement);
      await this.recordFailure(row, error);
      return false;
    }
  }

  private async recordFailure(row: AudioGenerationRecord, error: unknown): Promise<void> {
    const code = audioFailureCodeOf(error);
    const isCredit =
      error instanceof BusinessException && error.getStatus() === HttpStatus.PAYMENT_REQUIRED;
    const known = Object.values(AudioFailureCode).find((value) => value === code);
    const creditMessage =
      code === PLAN_LIMIT_FAILURE_CODE ? PLAN_LIMIT_FAILURE_MESSAGE : AUDIO_CREDIT_FAILURE_MESSAGE;
    const message = isCredit
      ? creditMessage
      : audioFailureMessage(known ?? AudioFailureCode.PROVIDER_FAILURE);
    const detail = error instanceof Error ? error.message : 'unknown error';
    this.logger.error(
      `processJob: id=${row.id} provider=${row.provider} FAILED code=${code} — ${detail}`,
    );
    await this.repository.fail(
      row.id,
      code === AudioFailureCode.GENERATION_TIMED_OUT
        ? AudioGenerationStatus.TIMED_OUT
        : AudioGenerationStatus.FAILED,
      code,
      message,
    );
  }
}
