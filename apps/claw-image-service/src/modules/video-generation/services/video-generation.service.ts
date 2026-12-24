import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';

import {
  VEO_MODEL_FALLBACK_CHAIN,
  VIDEO_FALLBACK_CHAIN,
  VIDEO_PROVIDER_GEMINI,
} from '../../../common/constants';
import { VideoFailureCode } from '../../../common/enums';
import { BusinessException, EntityNotFoundException } from '../../../common/errors';
import type { StoredFileRef } from '../../../common/types';
import { VideoGenerationStatus } from '../../../generated/prisma';
import { ImagePlanGateManager } from '../../image-generation/managers/image-plan-gate.manager';
import { CONTENT_SAFETY_PORT } from '../../content-safety/constants/content-safety.constants';
import {
  ContentSafetyNoAnswerPolicy,
  ContentSafetySurface,
} from '../../content-safety/enums/content-safety.enums';
import type { ContentSafetyPort } from '../../content-safety/types/content-safety.types';
import { type GenerateVideoDto } from '../dto/generate-video.dto';
import {
  NO_FALLBACK_CODES,
  VEO_MODEL_FALLBACK_CODES,
  VEO_MODELS_CHEAPER_THAN_OMNI,
  VIDEO_CHAIN_MAX_HOPS,
  VIDEO_CREDIT_FAILURE_MESSAGE,
} from '../constants/video-generation.constants';
import { videoFailureMessage } from '../constants/video-failure.constants';
import { VideoExecutionManager } from '../managers/video-execution.manager';
import { VideoProviderRegistryManager } from '../managers/video-provider-registry.manager';
import { VideoSourceImageManager } from '../managers/video-source-image.manager';
import { VideoGenerationRepository } from '../repositories/video-generation.repository';
import type {
  CreateVideoGenerationData,
  VideoGenerationRecord,
  VideoGenerationWithLatest,
} from '../types/video-generation.types';
import { VideoLimitsService } from './video-limits.service';
import { isVideoCancelledError } from '../utilities/video-cancel.utility';
import {
  storedVideoFailureMessage,
  videoFailureCodeOf,
} from '../utilities/video-provider-error.utility';
import { videoPriceKey } from '../utilities/video-price-key.utility';
import { toVideoView } from '../utilities/video-view.utility';

@Injectable()
export class VideoGenerationService {
  private readonly logger = new Logger(VideoGenerationService.name);

  constructor(
    private readonly repository: VideoGenerationRepository,
    private readonly execution: VideoExecutionManager,
    private readonly planGate: ImagePlanGateManager,
    private readonly sourceImages: VideoSourceImageManager,
    private readonly registry: VideoProviderRegistryManager,
    private readonly limits: VideoLimitsService,
    // The content gate (rule 78, item 10): refuses before any row, hold or vendor call.
    @Inject(CONTENT_SAFETY_PORT) private readonly safety: ContentSafetyPort,
  ) {}

  /**
   * Accepts a video request and returns at once: the job runs in the background
   * and the caller polls. The plan gate runs before a row is written, before any
   * PAYG hold and before any provider is dialled (the media features gate).
   */
  async enqueueGeneration(dto: GenerateVideoDto): Promise<VideoGenerationRecord> {
    // Unknown or switched-off provider: refused here, before the plan gate and before a row exists.
    this.registry.resolve(dto.provider);
    const target = this.acceptableTarget(dto);
    await this.planGate.assertCanGenerate(dto.userId);
    await this.assertContentAllowed(dto.userId, [dto.originalPrompt, dto.prompt], dto.sourceFileId);
    const row = await this.repository.create({
      userId: dto.userId,
      threadId: dto.threadId ?? null,
      userMessageId: dto.userMessageId ?? null,
      assistantMessageId: dto.assistantMessageId ?? null,
      prompt: dto.prompt,
      originalPrompt: dto.originalPrompt ?? null,
      provider: target.provider,
      model: target.model,
      durationSeconds: target.durationSeconds,
      aspectRatio: dto.aspectRatio,
      heightPixels: dto.heightPixels ?? null,
      isAutoMode: dto.isAutoMode,
      sourceFileId: dto.sourceFileId ?? null,
    });
    this.logger.log(
      `enqueueGeneration: id=${row.id} provider=${row.provider} model=${row.model} seconds=${String(row.durationSeconds)} auto=${String(row.isAutoMode)}`,
    );
    this.runInBackground(row);
    return row;
  }

  /**
   * The content check for a clip: the user's words and the start picture, if there is one. A video the judge
   * cannot answer for is refused ("try again shortly", nothing charged). A start picture that cannot be read is
   * left out here: the job itself fails on it later, before any vendor call.
   */
  private async assertContentAllowed(
    userId: string,
    texts: ReadonlyArray<string | null | undefined>,
    sourceFileId: string | null | undefined,
    requestId?: string,
  ): Promise<void> {
    const picture =
      sourceFileId === null || sourceFileId === undefined
        ? undefined
        : await this.sourceImages.load(sourceFileId, userId).catch(() => undefined);
    await this.safety.assertAllowed({
      surface: ContentSafetySurface.VIDEO_CLIP,
      userId,
      requestId,
      texts: texts.filter((text): text is string => typeof text === 'string' && text.length > 0),
      pictures: picture === undefined ? [] : [picture],
      onNoAnswer: ContentSafetyNoAnswerPolicy.REFUSE,
    });
  }

  /**
   * The (provider, model, length) a request will run on. A length, shape or size outside what the
   * model makes is refused in words with the nearest allowed value, never cut to fit. In AUTO mode the
   * other models of the chain are tried before refusing, so a shape one vendor cannot film (square on
   * Omni) falls to one that can.
   */
  private acceptableTarget(dto: GenerateVideoDto): {
    provider: string;
    model: string;
    durationSeconds: number;
  } {
    let firstRefusal: { code: string; message: string } | null = null;
    for (const candidate of this.candidatesOf(dto)) {
      const durationSeconds =
        dto.durationSeconds ?? this.limits.defaultSeconds(candidate.provider, candidate.model);
      const heightPixels =
        dto.heightPixels ?? this.limits.defaultHeight(candidate.provider, candidate.model);
      const refusal = this.limits.check({
        ...candidate,
        durationSeconds,
        aspectRatio: dto.aspectRatio,
        heightPixels,
      });
      if (refusal === null) {
        return { ...candidate, durationSeconds };
      }
      firstRefusal ??= refusal;
    }
    throw new BusinessException(
      firstRefusal?.message ?? 'This video request is not supported',
      firstRefusal?.code ?? 'VIDEO_REQUEST_NOT_SUPPORTED',
      HttpStatus.BAD_REQUEST,
    );
  }

  /** The asked model first; in AUTO mode then the other enabled vendors of the chain. */
  private candidatesOf(dto: GenerateVideoDto): Array<{ provider: string; model: string }> {
    const others = dto.isAutoMode
      ? VIDEO_FALLBACK_CHAIN.filter(
          (entry) => entry.provider !== dto.provider && this.registry.isEnabled(entry.provider),
        )
      : [];
    return [{ provider: dto.provider, model: dto.model }, ...others];
  }

  async getById(id: string): Promise<ReturnType<typeof toVideoView>> {
    const row = await this.repository.findById(id);
    if (row === null) {
      throw new EntityNotFoundException('Video generation', id);
    }
    return toVideoView(row);
  }

  /** Owner only. A stranger gets the same 404 as a missing id. */
  async getWithLatestForUser(id: string, userId: string): Promise<VideoGenerationWithLatest> {
    const row = await this.requireOwned(id, userId);
    const head = await this.headOf(row);
    return { ...toVideoView(row), latest: toVideoView(head) };
  }

  /** Owner only. The file of the row that delivered: a fallback or a retry may have made it. */
  async getStoredFileForUser(id: string, userId: string): Promise<StoredFileRef> {
    const head = await this.headOf(await this.requireOwned(id, userId));
    const isDone = head.status === VideoGenerationStatus.COMPLETED;
    return { fileId: isDone ? (head.assets.at(0)?.storageKey ?? null) : null };
  }

  /** Idempotent: 200 with the row's status after the call. */
  async cancelGenerationForUser(
    id: string,
    userId: string,
  ): Promise<{ id: string; status: VideoGenerationStatus; cancelled: boolean }> {
    await this.requireOwned(id, userId);
    const cancelled = await this.repository.cancelIfActive(id);
    const fresh = await this.requireOwned(id, userId);
    this.logger.log(
      `cancelGeneration: id=${id} cancelled=${String(cancelled)} status=${fresh.status}`,
    );
    return { id, status: fresh.status, cancelled };
  }

  /** Re-runs a failed, timed-out or cancelled generation as a successor row. */
  async retryGenerationForUser(id: string, userId: string): Promise<VideoGenerationRecord> {
    const row = await this.requireOwned(id, userId);
    const retryable: VideoGenerationStatus[] = [
      VideoGenerationStatus.FAILED,
      VideoGenerationStatus.TIMED_OUT,
      VideoGenerationStatus.CANCELLED,
    ];
    if (!retryable.includes(row.status) || row.supersededById !== null) {
      throw new BusinessException(
        'Only the latest failed or cancelled video can be retried',
        'VIDEO_NOT_RETRYABLE',
        HttpStatus.CONFLICT,
      );
    }
    await this.planGate.assertCanGenerate(userId);
    await this.assertContentAllowed(
      userId,
      [row.originalPrompt, row.prompt],
      row.sourceFileId,
      row.id,
    );
    const successor = await this.repository.createSuccessor(
      row.id,
      this.copyOf(row, row.isAutoMode),
    );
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
  private async headOf(row: VideoGenerationRecord): Promise<VideoGenerationRecord> {
    let head = row;
    for (let hop = 0; hop < VIDEO_CHAIN_MAX_HOPS && head.supersededById !== null; hop += 1) {
      const next = await this.repository.findById(head.supersededById);
      if (next?.userId !== row.userId) {
        break;
      }
      head = next;
    }
    return head;
  }

  private async requireOwned(id: string, userId: string): Promise<VideoGenerationRecord> {
    const row = await this.repository.findById(id);
    if (row?.userId !== userId) {
      throw new EntityNotFoundException('Video generation', id);
    }
    return row;
  }

  private copyOf(row: VideoGenerationRecord, isAutoMode: boolean): CreateVideoGenerationData {
    return {
      userId: row.userId,
      threadId: row.threadId,
      userMessageId: row.userMessageId,
      assistantMessageId: row.assistantMessageId,
      prompt: row.prompt,
      originalPrompt: row.originalPrompt,
      provider: row.provider,
      model: row.model,
      durationSeconds: row.durationSeconds,
      aspectRatio: row.aspectRatio,
      heightPixels: row.heightPixels,
      isAutoMode,
      sourceFileId: row.sourceFileId,
    };
  }

  /**
   * Fire-and-forget with a catch: an unhandled rejection in a background job would
   * take the whole process down, and every other user's job with it. Anything that
   * escapes `processJob` is logged and the row is failed so its spinner ends.
   */
  private runInBackground(row: VideoGenerationRecord): void {
    this.processWithFallback(row).catch((error: unknown) => {
      const detail = error instanceof Error ? error.message : 'unknown error';
      this.logger.error(`runInBackground: id=${row.id} escaped the job — ${detail}`);
      void this.repository
        .fail(
          row.id,
          'FAILED',
          VideoFailureCode.PROVIDER_FAILURE,
          videoFailureMessage(VideoFailureCode.PROVIDER_FAILURE),
        )
        .catch(() => null);
    });
  }

  /** Runs one attempt; an AUTO request that fails falls through to the next provider. */
  private async processWithFallback(
    row: VideoGenerationRecord,
    tried: readonly string[] = [videoPriceKey(row.model)],
  ): Promise<void> {
    const failure = await this.processJob(row);
    if (failure === null) {
      return;
    }
    const sibling = this.nextVeoModel(row, failure.code, tried);
    if (sibling !== null) {
      this.logger.warn(
        `processWithFallback: id=${row.id} ${row.model} refused (${failure.code}) — trying ${sibling}`,
      );
      const successor = await this.repository.createSuccessor(row.id, {
        ...this.copyOf(row, row.isAutoMode),
        model: sibling,
      });
      await this.processWithFallback(successor, [...tried, sibling]);
      return;
    }
    if (!row.isAutoMode) {
      return;
    }
    const next = this.nextCandidate(row, failure.code);
    if (next === null) {
      return;
    }
    this.logger.warn(
      `processWithFallback: id=${row.id} ${row.provider} failed (${failure.code}) — trying ${next.provider}`,
    );
    const successor = await this.repository.createSuccessor(row.id, {
      ...this.copyOf(row, true),
      provider: next.provider,
      model: next.model,
    });
    await this.processWithFallback(successor);
  }

  /**
   * Another Veo model to try when this one was refused for a model-specific reason,
   * manual pick or AUTO alike. Credit exhaustion (a different code) never gets here.
   */
  private nextVeoModel(
    row: VideoGenerationRecord,
    code: string,
    tried: readonly string[],
  ): string | null {
    return row.provider !== VIDEO_PROVIDER_GEMINI ||
      !VEO_MODEL_FALLBACK_CODES.includes(code) ||
      VEO_MODELS_CHEAPER_THAN_OMNI.includes(videoPriceKey(row.model))
      ? null
      : (VEO_MODEL_FALLBACK_CHAIN.find((model) => !tried.includes(model)) ?? null);
  }

  /** The next vendor of the chain that is on and takes this clip's length and shape; never one that would refuse it. */
  private nextCandidate(
    row: VideoGenerationRecord,
    code: string,
  ): { provider: string; model: string } | null {
    if (code === 'PAYG_CREDIT' || NO_FALLBACK_CODES.includes(code)) {
      return null;
    }
    const index = VIDEO_FALLBACK_CHAIN.findIndex((entry) => entry.provider === row.provider);
    return (
      VIDEO_FALLBACK_CHAIN.slice(index + 1).find(
        (entry) =>
          index >= 0 &&
          this.registry.isEnabled(entry.provider) &&
          this.limits.check({
            ...entry,
            durationSeconds: row.durationSeconds,
            aspectRatio: row.aspectRatio,
            heightPixels:
              row.heightPixels ?? this.limits.defaultHeight(entry.provider, entry.model),
          }) === null,
      ) ?? null
    );
  }

  /** One attempt. Returns the stored failure, or null on success or a user cancel. */
  private async processJob(row: VideoGenerationRecord): Promise<{ code: string } | null> {
    if (!(await this.repository.markStarting(row.id))) {
      return null;
    }
    try {
      // Before the hold: a refused image costs nothing and never reaches a provider.
      const sourceImage =
        row.sourceFileId === null
          ? undefined
          : await this.sourceImages.load(row.sourceFileId, row.userId);
      const result = await this.execution.execute({
        generationId: row.id,
        requestId: `video:${row.id}`,
        userId: row.userId,
        provider: row.provider,
        model: row.model,
        prompt: row.prompt,
        durationSeconds: row.durationSeconds,
        aspectRatio: row.aspectRatio,
        heightPixels: row.heightPixels ?? this.limits.defaultHeight(row.provider, row.model),
        ...(sourceImage === undefined ? {} : { sourceImage }),
        isCancelled: () => this.repository.isCancelled(row.id),
        onOperation: (operationId) => this.repository.setOperation(row.id, operationId),
        onHoldReserved: (reservationId) => this.repository.setReservation(row.id, reservationId),
      });
      await this.repository.advance(row.id, VideoGenerationStatus.FINALIZING);
      await this.repository.addOutputAsset({
        generationId: row.id,
        storageKey: result.fileId,
        mimeType: result.mimeType,
        sizeBytes: result.sizeBytes,
        durationSeconds: result.durationSeconds,
      });
      const completed = await this.repository.complete(row.id, result.latencyMs);
      if (!completed) {
        // A Stop won the race after the clip was made: the vendor has billed the job, so the hold is
        // finalized (a released hold is never charged later).
        await this.execution.settle(result.settlement);
        return null;
      }
      await this.execution.settle(result.settlement);
      this.logger.log(`processJob: id=${row.id} COMPLETED fileId=${result.fileId}`);
      return null;
    } catch (error: unknown) {
      return isVideoCancelledError(error) ? null : this.recordFailure(row, error);
    }
  }

  private async recordFailure(
    row: VideoGenerationRecord,
    error: unknown,
  ): Promise<{ code: string }> {
    const code = videoFailureCodeOf(error);
    const isCredit =
      error instanceof BusinessException && error.getStatus() === HttpStatus.PAYMENT_REQUIRED;
    const known = Object.values(VideoFailureCode).find((value) => value === code);
    const message = isCredit
      ? VIDEO_CREDIT_FAILURE_MESSAGE
      : storedVideoFailureMessage(known ?? VideoFailureCode.PROVIDER_FAILURE, error);
    const detail = error instanceof Error ? error.message : 'unknown error';
    this.logger.error(
      `processJob: id=${row.id} provider=${row.provider} FAILED code=${code} — ${detail}`,
    );
    await this.repository.fail(
      row.id,
      code === VideoFailureCode.GENERATION_TIMED_OUT ? 'TIMED_OUT' : 'FAILED',
      code,
      message,
    );
    return { code: isCredit ? 'PAYG_CREDIT' : code };
  }
}
