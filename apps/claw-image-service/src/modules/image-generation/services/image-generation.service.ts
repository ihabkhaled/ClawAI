import { HttpStatus, Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  type ClawRuntimeProgressEvent,
  EventPattern,
  type ImageFailedPayload,
} from '@claw/shared-types';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { ImageAssetRole, ImageGenerationStatus } from '../../../generated/prisma';
import { ImageGenerationRepository } from '../repositories/image-generation.repository';
import { ImageExecutionManager } from '../managers/image-execution.manager';
import { ImagePlanGateManager } from '../managers/image-plan-gate.manager';
import { ImageMediaMetricsService } from '../../metrics/services/image-media-metrics.service';
import { CONTENT_SAFETY_PORT } from '../../content-safety/constants/content-safety.constants';
import {
  ContentSafetyNoAnswerPolicy,
  ContentSafetySurface,
} from '../../content-safety/enums/content-safety.enums';
import type { ContentSafetyPort } from '../../content-safety/types/content-safety.types';
import { MEDIA_SETTING_KEYS } from '../../tunable-settings/constants/media-setting-keys.constants';
import { MediaSettingsService } from '../../tunable-settings/services/media-settings.service';
import {
  assertPicturesEnabled,
  assertRequestedReferences,
  referenceCountOf,
} from '../utilities/image-request-guard.utility';
import { ImageGenerationEventsService } from './image-generation-events.service';
import {
  type ExecuteImageInput,
  type GenerateImageParams,
  type GenerateImageResult,
  type ImageAttemptEnd,
  type ImageAttemptOptions,
  type ImageFailureDescription,
  type ImageFallbackChainState,
  type ImageGenerationAssetRecord,
  type ImageGenerationLatestSummary,
  type ImageGenerationRecord,
  type ImageGenerationView,
  type ImageModelRef,
  type ImageReference,
  type ImageSuccessorSpawner,
  TERMINAL_STATUSES,
} from '../types/image-generation.types';
import {
  describeImageFailure,
  isChainTerminalFailureCode,
  isCreditFailureCode,
} from '../utilities/image-failure.utility';
import { toImageProgressSnapshot } from '../utilities/image-progress.utility';
import { imageFailure } from '../adapter.utilities/provider-error.utility';
import {
  ImageCancelOutcome,
  ImageFailureCode,
  ImageGenerationMetricOutcome,
  ImageProviderCancel,
} from '../../../common/enums';
import { type ImageCancelResult } from '../types/image-cancel.types';
import { IMAGE_PRE_PROVIDER_STATUSES } from '../constants/image-cancel.constants';
import { isActiveImageStatus, isImageCancelledError } from '../utilities/image-cancel.utility';
import { successorDataFrom, toLatestSummary } from '../utilities/image-supersession.utility';
import { type ListImagesQueryDto } from '../dto/generate-image.dto';
import {
  isStorableReferenceSize,
  referenceFilename,
  sniffReferenceImageMime,
} from '../utilities/image-reference-mime.utility';
import { BusinessException } from '../../../common/errors';
import type { StoredFileRef } from '../../../common/types';
import {
  imageEditCapabilityOf,
  supportsImageEdit,
  supportsImageMask,
} from '@claw/shared-utilities';
import { assertValidImageMask, imageEditRefusal } from '../utilities/image-mask.utility';
import { toUprightImage } from '../utilities/image-orientation.utility';
import { IMAGE_FALLBACK_CHAIN, IMAGE_LOCAL_PROVIDERS } from '../../../common/constants';
import {
  IMAGE_AUTO_FALLBACK_MAX_ATTEMPTS,
  IMAGE_GENERATION_SUPERSEDED_CODE,
  IMAGE_SUPERSESSION_MAX_HOPS,
} from '../constants/image-supersession.constants';

@Injectable()
export class ImageGenerationService {
  private readonly logger = new Logger(ImageGenerationService.name);

  constructor(
    private readonly repository: ImageGenerationRepository,
    private readonly executionManager: ImageExecutionManager,
    private readonly eventsService: ImageGenerationEventsService,
    private readonly rabbitMQ: RabbitMQService,
    private readonly planGate: ImagePlanGateManager,
    private readonly mediaSettings: MediaSettingsService,
    // The content gate (rule 78, item 10): refuses before any row, hold or vendor call.
    @Inject(CONTENT_SAFETY_PORT) private readonly safety: ContentSafetyPort,
    // Optional so hand-built specs keep their shape; the global MetricsModule provides it.
    @Optional() private readonly metrics?: ImageMediaMetricsService,
  ) {}

  /**
   * The one entry for a new generation or edit, from chat (internal route) or
   * any other caller. The plan gate runs FIRST (ADR-122): a refused user leaves
   * no row, no event, no PAYG hold and no provider call behind.
   */
  async enqueueGeneration(params: GenerateImageParams): Promise<ImageGenerationRecord> {
    this.assertRequestFits(params);
    await this.planGate.assertCanGenerate(params.userId);
    await this.assertRequestContent(params);
    // A mask is checked BEFORE a row exists: a refused mask leaves nothing behind.
    const mask = await this.prepareMask(params);
    const record = await this.repository.create({
      userId: params.userId,
      threadId: params.threadId,
      userMessageId: params.userMessageId,
      assistantMessageId: params.assistantMessageId,
      prompt: params.prompt,
      originalPrompt: params.originalPrompt,
      provider: params.provider,
      model: params.model,
      width: params.width,
      height: params.height,
      quality: params.quality,
      style: params.style,
    });
    const reference = await this.storeReference(record.id, params);
    const additional = reference ? await this.storeAdditionalReferences(record.id, params) : [];
    await this.storeMask(record.id, params, mask);

    await this.repository.createEvent({
      generationId: record.id,
      status: 'QUEUED',
      payloadJson: { provider: record.provider, model: record.model },
    });

    this.eventsService.publish({
      generationId: record.id,
      status: 'QUEUED',
      provider: record.provider,
      model: record.model,
    });

    this.logger.log(
      `image_generation.enqueued id=${record.id} thread=${record.threadId ?? 'none'} userMessage=${record.userMessageId ?? 'none'} reference=${String(reference !== undefined)}`,
    );

    // Fire-and-forget: process the job asynchronously
    void this.processJobWithFallback(
      record.id,
      params.isAutoMode ?? false,
      reference,
      mask,
      additional,
    );

    return record;
  }

  async getById(id: string): Promise<ImageGenerationRecord> {
    const record = await this.repository.findById(id);
    if (!record) {
      throw new BusinessException(
        'Image generation not found',
        'IMAGE_NOT_FOUND',
        HttpStatus.NOT_FOUND,
      );
    }
    return record;
  }

  /**
   * The owner's generation, or the SAME 404 a missing id gets.
   *
   * A stranger must not be able to tell "exists but not yours" from "does not
   * exist", so both paths throw the identical exception.
   */
  async getByIdForUser(id: string, userId: string): Promise<ImageGenerationRecord> {
    const record = await this.getById(id);
    if (record.userId !== userId) {
      throw new BusinessException(
        'Image generation not found',
        'IMAGE_NOT_FOUND',
        HttpStatus.NOT_FOUND,
      );
    }
    return record;
  }

  /**
   * `GET /images/:id`: the owner's row plus `latest`, the head of its
   * supersession chain — what an AUTO fallback or a retry-alternate actually
   * produced. A card restored after a refresh renders `latest`, so a fallback
   * that succeeded is no longer hidden behind the original FAILED row.
   */
  async getWithLatestForUser(id: string, userId: string): Promise<ImageGenerationView> {
    const record = await this.getByIdForUser(id, userId);
    const latest = await this.resolveLatest(record, userId);
    // A link the walk refused to follow is not shown either — not even its id.
    const ownLink = latest.id === record.id ? latest.supersededById : record.supersededById;
    return { ...record, supersededById: ownLink, latest };
  }

  /** Owner only. The file of the row that delivered: a fallback or a retry may have made it. */
  async getStoredFileForUser(id: string, userId: string): Promise<StoredFileRef> {
    const latest = await this.resolveLatest(await this.getByIdForUser(id, userId), userId);
    const isDone = latest.status === ImageGenerationStatus.COMPLETED;
    return { fileId: isDone ? (latest.assets.at(0)?.storageKey ?? null) : null };
  }

  /**
   * Owner-only retry for the public route. `retryGeneration` itself trusts its
   * caller (the service-token-guarded internal route); a user-facing route that
   * called it directly let any user re-run — and bill — someone else's job.
   */
  async retryGenerationForUser(
    generationId: string,
    userId: string,
  ): Promise<ImageGenerationRecord> {
    await this.getByIdForUser(generationId, userId);
    return this.retryGeneration(generationId);
  }

  /** Owner-only alternate-model retry for the public route; see `retryGenerationForUser`. */
  async retryWithAlternateModelForUser(
    generationId: string,
    userId: string,
    provider?: string,
    model?: string,
  ): Promise<ImageGenerationRecord> {
    await this.getByIdForUser(generationId, userId);
    return this.retryWithAlternateModel(generationId, provider, model);
  }

  /**
   * `POST /images/:id/cancel` — owner only (a stranger gets the missing-id 404).
   *
   * One conditional write (`cancelIfActive`) decides: a row still running
   * becomes CANCELLED; a finished one is left alone and its status returned
   * (idempotent, never a 409). An in-flight provider call is not stopped by
   * this write — the execution path sees CANCELLED when the call returns,
   * drops the result and releases the hold. Only a local runtime is asked to
   * interrupt; a cloud provider cannot be, and the log says so.
   */
  async cancelGenerationForUser(generationId: string, userId: string): Promise<ImageCancelResult> {
    const record = await this.getByIdForUser(generationId, userId);
    const cancelled = isActiveImageStatus(record.status)
      ? await this.repository.cancelIfActive(generationId)
      : null;
    if (cancelled === null) {
      const current = await this.getById(generationId);
      this.logCancel(generationId, record.status, ImageCancelOutcome.NOOP, false, 'n/a');
      return { generationId, status: current.status };
    }
    const providerCancel = IMAGE_PRE_PROVIDER_STATUSES.includes(record.status)
      ? ImageProviderCancel.NOT_STARTED
      : await this.executionManager.requestProviderCancel(generationId, record.provider);
    await this.repository.createEvent({
      generationId,
      status: ImageGenerationStatus.CANCELLED,
      payloadJson: { fromStatus: record.status, providerCancel },
    });
    this.publishCancelled(cancelled);
    // No hold is released HERE: a pre-provider row never took one, and an
    // in-flight one is released by the execution path when the call returns.
    this.logCancel(
      generationId,
      record.status,
      ImageCancelOutcome.CANCELLED,
      false,
      providerCancel,
    );
    return { generationId, status: ImageGenerationStatus.CANCELLED };
  }

  /**
   * Internal (service token) cancel for chat-service Stop: same owner check and
   * conditional write as the public route, answered as `{id, status, cancelled}`.
   * `cancelled` is true only when THIS call moved an active row to CANCELLED.
   */
  async cancelGenerationForService(
    generationId: string,
    userId: string,
  ): Promise<{ id: string; status: ImageGenerationStatus; cancelled: boolean }> {
    const before = await this.getByIdForUser(generationId, userId);
    const result = await this.cancelGenerationForUser(generationId, userId);
    return {
      id: generationId,
      status: result.status,
      cancelled:
        isActiveImageStatus(before.status) && result.status === ImageGenerationStatus.CANCELLED,
    };
  }

  async listByUser(
    userId: string,
    query: ListImagesQueryDto,
  ): Promise<{
    data: ImageGenerationRecord[];
    meta: { total: number; page: number; limit: number; totalPages: number };
  }> {
    const [data, total] = await Promise.all([
      this.repository.findByUserId(userId, query.page, query.limit),
      this.repository.countByUserId(userId),
    ]);
    return {
      data,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async retryGeneration(generationId: string): Promise<ImageGenerationRecord> {
    this.logger.log(`retryGeneration: retrying generation ${generationId}`);
    assertPicturesEnabled(this.mediaSettings);
    const record = await this.getById(generationId);
    this.assertChainHead(record);
    // A retry is a new paid run for the job's owner; a plan that lost the
    // feature or this model since (downgrade, expired trial) must not re-run it.
    await this.planGate.assertCanGenerate(record.userId);
    await this.planGate.assertCanUseModel(record.userId, record);
    if (record.status === ImageGenerationStatus.CANCELLED) {
      return this.retryCancelled(record);
    }

    await this.repository.updateStatus(generationId, ImageGenerationStatus.QUEUED, {
      errorCode: undefined,
      errorMessage: undefined,
    });

    await this.repository.createEvent({
      generationId,
      status: ImageGenerationStatus.QUEUED,
      payloadJson: { retried: true },
    });

    this.eventsService.publish({
      generationId,
      status: 'QUEUED',
      provider: record.provider,
      model: record.model,
    });

    this.logger.log(`image_generation.retried id=${generationId}`);
    // No in-memory reference on a retry: processJob reads the stored one.
    void this.processJob(generationId);

    return this.getById(generationId);
  }

  async retryWithAlternateModel(
    generationId: string,
    provider?: string,
    model?: string,
  ): Promise<ImageGenerationRecord> {
    this.logger.log(
      `retryWithAlternateModel: retrying generation ${generationId} with provider=${provider ?? 'auto'} model=${model ?? 'auto'}`,
    );
    assertPicturesEnabled(this.mediaSettings);
    const record = await this.getById(generationId);
    this.assertChainHead(record);
    await this.planGate.assertCanGenerate(record.userId);
    const { provider: targetProvider, model: targetModel } = await this.resolveAlternateModel(
      record,
      provider,
      model,
    );
    const newRecord = await this.cloneAsAlternate(record, targetProvider, targetModel);

    this.logger.log(
      `image_generation.alternate id=${newRecord.id} from=${record.provider}/${record.model} to=${targetProvider}/${targetModel}`,
    );

    void this.processJob(newRecord.id);
    return newRecord;
  }

  /**
   * A CANCELLED row is never re-opened: its abandoned provider call may still
   * be running, and CANCELLED is what keeps that call's result out. The retry
   * runs as a successor row on the same provider/model instead (same
   * supersession rules as retry-alternate).
   */
  private async retryCancelled(record: ImageGenerationRecord): Promise<ImageGenerationRecord> {
    const successor = await this.cloneAsAlternate(record, record.provider, record.model);
    this.logger.log(
      `image_generation.retried id=${record.id} successor=${successor.id} from=CANCELLED`,
    );
    void this.processJob(successor.id);
    return successor;
  }

  /**
   * Only the head of a chain may be retried. A superseded row already handed
   * its job on; re-running it would start a second, invisible branch — billed,
   * and pointed at by nothing.
   */
  private assertChainHead(record: ImageGenerationRecord): void {
    if (record.supersededById !== null) {
      throw new BusinessException(
        'This image generation was already continued by another attempt',
        IMAGE_GENERATION_SUPERSEDED_CODE,
        HttpStatus.CONFLICT,
      );
    }
  }

  /**
   * Follows `supersededById` from the asked-for row to the newest one, at most
   * `IMAGE_SUPERSESSION_MAX_HOPS` links. Every hop is owner-checked: a link to
   * a missing row or to someone else's row ends the walk at the last row this
   * user owns, and that row's link is reported as null, so the chain can never
   * be used to read — or even name — another user's job. A walk cut short by
   * the hop bound keeps its link, so a reader can continue from `latest`.
   */
  private async resolveLatest(
    record: ImageGenerationRecord,
    userId: string,
  ): Promise<ImageGenerationLatestSummary> {
    let current = record;
    for (let hop = 0; hop < IMAGE_SUPERSESSION_MAX_HOPS; hop++) {
      if (current.supersededById === null) {
        break;
      }
      const next = await this.repository.findById(current.supersededById);
      if (next?.userId !== userId) {
        this.logger.warn(`resolveLatest: chain from ${record.id} stops at ${current.id}`);
        return { ...toLatestSummary(current), supersededById: null };
      }
      current = next;
    }
    return toLatestSummary(current);
  }

  /**
   * Keeps the reference image a retry will need, always as a file-service id.
   * An upload (`referenceFileId`) is stored by its id — the bytes already live
   * in file-service. Bare base64 with no id is first stored as the OWNER's
   * file (type sniffed from magic bytes, size-capped), then referenced the
   * same way. A reference that is not a recognised image, too large, or that
   * file-service refuses is still used on this send, but not kept — so a
   * retry has nothing to re-read, exactly as before.
   */
  private async storeReference(
    generationId: string,
    params: GenerateImageParams,
  ): Promise<ImageReference | undefined> {
    if (!params.referenceImageBase64) {
      return undefined;
    }
    if (params.referenceFileId && params.referenceImageMimeType) {
      await this.repository.createReferenceAsset({
        generationId,
        fileId: params.referenceFileId,
        mimeType: params.referenceImageMimeType,
      });
    } else if (params.referenceFileId === undefined) {
      await this.storeBareReference(generationId, params.userId, params.referenceImageBase64);
    }
    return { base64: params.referenceImageBase64, mimeType: params.referenceImageMimeType };
  }

  /**
   * Keeps the extra reference pictures of a send the same way as the main one (an upload by its
   * file id, bare base64 as the owner's file), so a retry reads them all back. The list is
   * handed on as sent; the limit is checked at the provider call, not here, so a refusal is
   * the one failure the user sees.
   */
  private async storeAdditionalReferences(
    generationId: string,
    params: GenerateImageParams,
  ): Promise<ImageReference[]> {
    const extras = params.additionalReferences ?? [];
    for (const extra of extras) {
      if (extra.fileId !== undefined && extra.mimeType !== undefined) {
        await this.repository.createReferenceAsset({
          generationId,
          fileId: extra.fileId,
          mimeType: extra.mimeType,
        });
      } else if (extra.fileId === undefined) {
        await this.storeBareReference(generationId, params.userId, extra.base64);
      }
    }
    return extras.map((extra) => ({ base64: extra.base64, mimeType: extra.mimeType }));
  }

  /** Stores bare-base64 reference bytes as the owner's file; never fails the send. */
  private async storeBareReference(
    generationId: string,
    userId: string,
    base64: string,
  ): Promise<void> {
    const mimeType = sniffReferenceImageMime(base64);
    if (mimeType === undefined || !isStorableReferenceSize(base64)) {
      this.logger.warn(
        `storeReference: bare reference not kept id=${generationId} recognised=${String(mimeType !== undefined)} base64Len=${String(base64.length)}`,
      );
      return;
    }
    try {
      const fileId = await this.executionManager.storeReferenceImage(
        userId,
        referenceFilename(generationId, mimeType),
        mimeType,
        base64,
      );
      await this.repository.createReferenceAsset({ generationId, fileId, mimeType });
      this.logger.log(`storeReference: bare reference stored id=${generationId} file=${fileId}`);
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : 'unknown error';
      this.logger.warn(`storeReference: bare reference not kept id=${generationId} — ${detail}`);
    }
  }

  /**
   * Records the chat assistant message that shows this generation's card.
   * The message is stored after the generation was dispatched, so chat links
   * it afterwards. Owner-checked on every row; only an unset id is written
   * (first link wins), and successors an AUTO fallback already spawned get
   * it too (≤ `IMAGE_SUPERSESSION_MAX_HOPS`). Returns how many rows changed;
   * 0 for a missing or foreign generation — never an error that names it.
   */
  async linkAssistantMessage(
    generationId: string,
    userId: string,
    assistantMessageId: string,
  ): Promise<number> {
    let linked = 0;
    let currentId: string | null = generationId;
    for (let hop = 0; hop <= IMAGE_SUPERSESSION_MAX_HOPS && currentId !== null; hop++) {
      const row: ImageGenerationRecord | null = await this.repository.findById(currentId);
      if (row?.userId !== userId) break;
      linked += await this.repository.setAssistantMessageIfUnset(
        row.id,
        userId,
        assistantMessageId,
      );
      currentId = row.supersededById;
    }
    this.logger.log(
      `linkAssistantMessage: id=${generationId} message=${assistantMessageId} rows=${String(linked)}`,
    );
    return linked;
  }

  /**
   * Loads and validates a mask (pack §81, API only). Both files are read
   * through file-service's owner-checked content route, so a mask or source
   * the user does not own fails. 422 when there is no reference to mask, the
   * provider cannot apply a mask, or the mask is not a same-size alpha PNG.
   */
  private async prepareMask(params: GenerateImageParams): Promise<ImageReference | undefined> {
    if (params.maskFileId === undefined) return undefined;
    if (params.referenceFileId === undefined) {
      throw imageEditRefusal(ImageFailureCode.MASK_INVALID, 'a mask needs an attached image');
    }
    if (!supportsImageMask(params.provider)) {
      throw imageEditRefusal(ImageFailureCode.MASK_NOT_SUPPORTED, params.provider);
    }
    const [mask, source] = await Promise.all([
      this.executionManager.loadStoredReference(params.maskFileId, params.userId),
      this.executionManager.loadStoredReference(params.referenceFileId, params.userId),
    ]);
    // Against the picture as the user saw it when drawing: EXIF orientation applied.
    assertValidImageMask(mask, await toUprightImage(source));
    return mask;
  }

  /** Keeps the mask's file id (role MASK) so a retry or successor applies the same mask. */
  private async storeMask(
    generationId: string,
    params: GenerateImageParams,
    mask: ImageReference | undefined,
  ): Promise<void> {
    if (mask === undefined || params.maskFileId === undefined) return;
    await this.repository.createReferenceAsset({
      generationId,
      fileId: params.maskFileId,
      mimeType: mask.mimeType ?? 'image/png',
      role: ImageAssetRole.MASK,
    });
  }

  /** The model the caller named, or the next of the chain; either way only one the owner's plan allows. */
  private async resolveAlternateModel(
    record: ImageGenerationRecord,
    provider?: string,
    model?: string,
  ): Promise<ImageModelRef> {
    if (provider && model) {
      await this.planGate.assertCanUseModel(record.userId, { provider, model });
      return { provider, model };
    }
    const currentKey = `${record.provider}/${record.model}`;
    const currentIdx = IMAGE_FALLBACK_CHAIN.findIndex(
      (c) => `${c.provider}/${c.model}` === currentKey,
    );
    // From the next one on, then around to the start.
    const others = [
      ...IMAGE_FALLBACK_CHAIN.slice(currentIdx + 1),
      ...IMAGE_FALLBACK_CHAIN.slice(0, currentIdx + 1),
    ].filter((c) => `${c.provider}/${c.model}` !== currentKey);
    if (others.length === 0) {
      throw new BusinessException('No alternate image model available', 'NO_ALTERNATE_MODEL');
    }
    const next = await this.planGate.firstAllowedModel(record.userId, others);
    if (next === undefined) {
      throw this.planGate.modelNotOnPlan();
    }
    return next;
  }

  private async cloneAsAlternate(
    record: ImageGenerationRecord,
    targetProvider: string,
    targetModel: string,
  ): Promise<ImageGenerationRecord> {
    const newRecord = await this.repository.createSuccessor(
      record.id,
      successorDataFrom(record, { provider: targetProvider, model: targetModel }, true),
    );

    await this.repository.createEvent({
      generationId: newRecord.id,
      status: ImageGenerationStatus.QUEUED,
      payloadJson: {
        alternateOf: record.id,
        provider: targetProvider,
        model: targetModel,
      },
    });

    this.eventsService.publish({
      generationId: newRecord.id,
      status: 'QUEUED',
      provider: targetProvider,
      model: targetModel,
    });
    this.publishSuperseded(record, newRecord);

    return newRecord;
  }

  /** Tells the predecessor's listeners which row to follow now. */
  private publishSuperseded(
    predecessor: ImageGenerationRecord,
    successor: ImageGenerationRecord,
  ): void {
    this.eventsService.publish({
      generationId: predecessor.id,
      status: predecessor.status,
      provider: successor.provider,
      model: successor.model,
      supersededById: successor.id,
    });
  }

  /**
   * Runs the job, and in AUTO mode lets each failed attempt hand itself to the
   * next provider — EDGE CASE E3.
   *
   * Each attempt is a genuinely separate paid provider call, so each takes its
   * own reservation; there is no way to hold once and attempt N times. The
   * successor is created and linked BEFORE the failure is published (see
   * `spawnFallback`), so the FAILED event a listener sees already names the
   * row to follow. The loop is bounded by the attempt cap.
   */
  private async processJobWithFallback(
    generationId: string,
    isAutoMode: boolean,
    reference: ImageReference | undefined,
    mask?: ImageReference,
    additional: ImageReference[] = [],
  ): Promise<void> {
    const chain: ImageFallbackChainState = {
      attempts: 0,
      paidBlocked: false,
      requiresEdit: reference !== undefined,
      requiresMask: mask !== undefined,
      referenceCount: reference === undefined ? 0 : 1 + additional.length,
    };
    const spawnSuccessor: ImageSuccessorSpawner | undefined = isAutoMode
      ? async (failed, described) => this.spawnFallback(failed, described, chain)
      : undefined;
    let nextId: string | undefined = generationId;
    for (let hop = 0; nextId !== undefined && hop <= IMAGE_AUTO_FALLBACK_MAX_ATTEMPTS; hop++) {
      nextId = await this.processJob(nextId, {
        reference,
        mask,
        additionalReferences: additional,
        spawnSuccessor,
      });
    }
  }

  /**
   * Picks, creates and links the next AUTO attempt after a failure.
   *
   * What must never happen is billing N attempts against a wallet that could
   * only afford one, so the moment an attempt is refused for credit,
   * `paidBlocked` latches and every later candidate is filtered down to the
   * LOCAL providers. It degrades rather than stopping outright because that is
   * decision D4: at zero credit, PAYG is blocked and local keeps working.
   */
  private async spawnFallback(
    failed: ImageGenerationRecord,
    described: ImageFailureDescription,
    chain: ImageFallbackChainState,
  ): Promise<string | undefined> {
    if (isChainTerminalFailureCode(described.errorCode)) {
      this.logger.warn(
        `Auto-fallback skipped for ${failed.id}: ${described.errorCode} — another provider would fail the same way`,
      );
      return undefined;
    }
    if (isCreditFailureCode(described.errorCode)) {
      chain.paidBlocked = true;
    }
    const failedKey = `${failed.provider}/${failed.model}`;
    const next =
      chain.attempts < IMAGE_AUTO_FALLBACK_MAX_ATTEMPTS
        ? await this.findAllowedFallback(failed.userId, failedKey, chain)
        : undefined;
    if (!next) {
      this.logger.warn('All auto-fallback attempts exhausted');
      return undefined;
    }
    chain.attempts += 1;
    this.logger.log(
      `Auto-fallback attempt ${String(chain.attempts)}: ${failedKey} → ${next.provider}/${next.model}${chain.paidBlocked ? ' (local only — credit refused)' : ''}`,
    );
    const successor = await this.repository.createSuccessor(
      failed.id,
      successorDataFrom(failed, next, false),
    );
    this.eventsService.publish({
      generationId: successor.id,
      status: 'QUEUED',
      provider: next.provider,
      model: next.model,
    });
    return successor.id;
  }

  /** The next rung the owner's plan allows. A plan that cannot be read allows none, so the chain ends. */
  private async findAllowedFallback(
    userId: string,
    currentKey: string,
    chain: ImageFallbackChainState,
  ): Promise<ImageModelRef | undefined> {
    try {
      return await this.planGate.firstAllowedModel(userId, this.fallbacksAfter(currentKey, chain));
    } catch (error: unknown) {
      this.logger.warn(
        `findAllowedFallback: plan not readable, no fallback - ${error instanceof Error ? error.message : 'unknown error'}`,
      );
      return undefined;
    }
  }

  /**
   * The next rungs of the chain this job may use: local only after a credit
   * refusal; for an edit only providers that use the reference (a text-only
   * rung would ignore the user's image) and take as many pictures as were attached;
   * for a masked edit only mask-capable.
   */
  private fallbacksAfter(currentKey: string, chain: ImageFallbackChainState): ImageModelRef[] {
    const idx = IMAGE_FALLBACK_CHAIN.findIndex((c) => `${c.provider}/${c.model}` === currentKey);
    return IMAGE_FALLBACK_CHAIN.slice(idx + 1).filter(
      (c) =>
        (!chain.paidBlocked || IMAGE_LOCAL_PROVIDERS.includes(c.provider)) &&
        (!chain.requiresEdit || supportsImageEdit(c.provider)) &&
        chain.referenceCount <= (imageEditCapabilityOf(c.provider)?.maxReferences ?? 0) &&
        (!chain.requiresMask || supportsImageMask(c.provider)),
    );
  }

  /**
   * One attempt of one row. Returns the id of the row that took the job over
   * when this attempt failed and a successor was spawned, else undefined.
   */
  private async processJob(
    generationId: string,
    options: ImageAttemptOptions = {},
  ): Promise<string | undefined> {
    const generation = await this.repository.findById(generationId);
    if (!generation) {
      return undefined;
    }

    if ((TERMINAL_STATUSES as readonly string[]).includes(generation.status)) {
      return undefined;
    }

    const startedAt = Date.now();
    const started =
      (await this.transitionStatus(
        generationId,
        'STARTING',
        generation.provider,
        generation.model,
      )) &&
      (await this.transitionStatus(
        generationId,
        'GENERATING',
        generation.provider,
        generation.model,
      ));
    if (!started) {
      // Cancelled before any provider call: no hold was taken, nothing to undo.
      this.discardCancelled(generation, ImageGenerationStatus.STARTING, false);
      this.recordAttempt(
        generation,
        { outcome: ImageGenerationMetricOutcome.CANCELLED },
        startedAt,
      );
      return undefined;
    }

    const end = await this.runAttempt(generationId, generation, options);
    this.recordAttempt(generation, end, startedAt);
    return end.successorId;
  }

  /**
   * The content check of a new request: its words and every reference picture, before a row, a hold or a
   * vendor call. A silent judge lets a picture go on.
   */
  private assertRequestContent(params: GenerateImageParams): Promise<void> {
    const hasReference = params.referenceImageBase64 !== undefined;
    return this.assertContentAllowed(
      params.userId,
      undefined,
      [params.originalPrompt, params.prompt],
      [
        hasReference
          ? { base64: params.referenceImageBase64 ?? '', mimeType: params.referenceImageMimeType }
          : undefined,
        ...(hasReference ? (params.additionalReferences ?? []) : []),
      ],
    );
  }

  /**
   * The admin switch and the picture count, checked before the plan gate's paid lookup and before any
   * row, hold or provider call.
   */
  private assertRequestFits(params: GenerateImageParams): void {
    assertPicturesEnabled(this.mediaSettings);
    assertRequestedReferences(
      params.provider,
      referenceCountOf(params),
      params.isAutoMode ?? false,
      this.mediaSettings.readMediaNumber(MEDIA_SETTING_KEYS.imageReferenceMax),
    );
  }

  /** The content gate for one picture request; throws `CONTENT_NOT_ALLOWED` (422) when it is refused. */
  private async assertContentAllowed(
    userId: string,
    requestId: string | undefined,
    texts: ReadonlyArray<string | null | undefined>,
    pictures: ReadonlyArray<{ base64: string; mimeType?: string } | undefined>,
  ): Promise<void> {
    await this.safety.assertAllowed({
      surface: ContentSafetySurface.PICTURE,
      userId,
      requestId,
      texts: texts.filter((text): text is string => typeof text === 'string' && text.length > 0),
      pictures: pictures.filter((picture) => picture !== undefined),
      onNoAnswer: ContentSafetyNoAnswerPolicy.CONTINUE,
    });
  }

  /** The provider call and its persistence, or the failure path; never throws. */
  private async runAttempt(
    generationId: string,
    generation: ImageGenerationRecord,
    options: ImageAttemptOptions,
  ): Promise<ImageAttemptEnd> {
    try {
      const stored =
        options.reference === undefined ? await this.readStoredReferences(generation) : undefined;
      const reference = options.reference ?? stored?.reference;
      const additional = options.additionalReferences ?? stored?.additional ?? [];
      // A mask only ever exists beside a reference.
      const mask = options.mask ?? (reference ? await this.readStoredMask(generation) : undefined);
      // Every attempt (first, retry, alternate model, fallback rung) re-checks the same words and pictures
      // before any hold; the answer is cached, so a repeat costs nothing.
      await this.assertContentAllowed(
        generation.userId,
        generation.id,
        [generation.originalPrompt, generation.prompt],
        [reference, ...additional],
      );
      return {
        outcome: await this.executeAndPersistGeneration(
          generationId,
          generation,
          reference,
          mask,
          additional,
        ),
      };
    } catch (error: unknown) {
      return this.handleProcessJobFailure(generationId, generation, error, options.spawnSuccessor);
    }
  }

  /** One attempt, counted by provider and outcome (pack §67). Never an id or a prompt. */
  private recordAttempt(
    generation: ImageGenerationRecord,
    end: ImageAttemptEnd,
    startedAt: number,
  ): void {
    this.metrics?.recordGeneration(generation.provider, end.outcome, Date.now() - startedAt);
  }

  /**
   * The stored reference pictures for a retry, in the order they were attached: the main one,
   * then the extras. A job that never had a reference has none; one that cannot be read back
   * fails the retry (`REFERENCE_UNAVAILABLE`) rather than drawing without it.
   */
  private async readStoredReferences(
    generation: ImageGenerationRecord,
  ): Promise<{ reference?: ImageReference; additional: ImageReference[] }> {
    const asset = await this.repository.findReferenceAsset(generation.id);
    if (!asset) {
      return { additional: [] };
    }
    const reference = await this.executionManager.loadStoredReference(
      asset.storageKey,
      generation.userId,
    );
    const extraAssets = await this.repository.findAdditionalReferenceAssets(
      generation.id,
      asset.id,
    );
    const additional: ImageReference[] = [];
    for (const extra of extraAssets) {
      additional.push(
        await this.executionManager.loadStoredReference(extra.storageKey, generation.userId),
      );
    }
    return { reference, additional };
  }

  /** The stored mask for a retry, or undefined when the job never had one. */
  private async readStoredMask(
    generation: ImageGenerationRecord,
  ): Promise<ImageReference | undefined> {
    const asset = await this.repository.findMaskAsset(generation.id);
    return asset
      ? this.executionManager.loadStoredReference(asset.storageKey, generation.userId)
      : undefined;
  }

  private async executeAndPersistGeneration(
    generationId: string,
    generation: ImageGenerationRecord,
    reference: ImageReference | undefined,
    mask?: ImageReference,
    additional: ImageReference[] = [],
  ): Promise<ImageGenerationMetricOutcome> {
    const result = await this.executionManager.execute({
      ...this.buildExecuteInput(generationId, generation, reference, additional),
      maskImageBase64: mask?.base64,
    });

    const asset = await this.persistAsset(generationId, generation, result);
    if (asset === null) {
      // The bytes are already in file-service; the cancel won before FINALIZING.
      await this.executionManager.discardStoredImage(
        result.fileId,
        generation.userId,
        generationId,
      );
      await this.discardWithRelease(generation, ImageGenerationStatus.FINALIZING, result);
      return ImageGenerationMetricOutcome.CANCELLED;
    }
    // COMPLETED is written BEFORE the hold settles and only if the row is not
    // CANCELLED — so a cancel either wins (asset removed, hold released) or
    // loses (row COMPLETED, hold finalized); never a charged CANCELLED row.
    const completedGen = await this.repository.updateStatus(generationId, 'COMPLETED', {
      revisedPrompt: result.revisedPrompt ?? undefined,
      completedAt: new Date(),
      latencyMs: result.latencyMs,
    });
    if (completedGen === null) {
      await this.repository.deleteAsset(asset.id);
      await this.executionManager.discardStoredImage(
        result.fileId,
        generation.userId,
        generationId,
      );
      await this.discardWithRelease(generation, ImageGenerationStatus.FINALIZING, result);
      return ImageGenerationMetricOutcome.CANCELLED;
    }
    // Settled only now, on the units measured from the provider response: the
    // user is charged for an image that exists as a file AND an asset row.
    await this.executionManager.settle(result.settlement);

    await this.publishCompletionEvents(generationId, generation, completedGen, asset, result);
    this.logger.log(`image_generation.completed id=${generationId}`);
    return ImageGenerationMetricOutcome.COMPLETED;
  }

  private buildExecuteInput(
    generationId: string,
    generation: ImageGenerationRecord,
    reference: ImageReference | undefined,
    additional: ImageReference[] = [],
  ): ExecuteImageInput {
    return {
      prompt: generation.prompt,
      provider: generation.provider,
      model: generation.model,
      userId: generation.userId,
      generationId,
      // Fresh per ENTRY into the job, not per generation row. `reserve` is
      // idempotent on (userId, requestId), so reusing the row id would make
      // `POST /images/:id/retry` — which re-runs the SAME row — settle a second
      // real provider call against the first attempt's hold and bill it once.
      requestId: `${generationId}:${randomUUID()}`,
      width: generation.width,
      height: generation.height,
      quality: generation.quality ?? undefined,
      style: generation.style ?? undefined,
      referenceImageBase64: reference?.base64,
      referenceImageMimeType: reference?.mimeType,
      additionalReferences: additional.length > 0 ? additional : undefined,
      onProgress: (event) => {
        this.publishProgress(generation, event);
      },
      // Read from the DB row, so a cancel taken on any replica is seen here.
      isCancelled: async () =>
        (await this.repository.findStatus(generationId)) === ImageGenerationStatus.CANCELLED,
      // The row carries the open hold, so a restart mid-call can still release it.
      onHoldReserved: async (reservationId) =>
        this.repository.recordPaygReservation(generationId, reservationId),
    };
  }

  /** The provider already answered but the row was cancelled: hold back, result dropped. */
  private async discardWithRelease(
    generation: ImageGenerationRecord,
    stage: ImageGenerationStatus,
    result: GenerateImageResult,
  ): Promise<void> {
    const holdReleased = await this.executionManager.settleCancelledAfterVendor(result.settlement);
    this.discardCancelled(generation, stage, holdReleased);
  }

  /**
   * The execution path found its row CANCELLED. Nothing is written over it and
   * no successor is spawned; CANCELLED is re-published on this replica's SSE
   * stream so a listener attached here sees it too.
   */
  private discardCancelled(
    generation: ImageGenerationRecord,
    stage: ImageGenerationStatus,
    holdReleased: boolean,
  ): void {
    this.publishCancelled(generation);
    this.logCancel(generation.id, stage, ImageCancelOutcome.DISCARDED, holdReleased, 'n/a');
  }

  private publishCancelled(generation: ImageGenerationRecord): void {
    this.eventsService.publish({
      generationId: generation.id,
      status: ImageGenerationStatus.CANCELLED,
      provider: generation.provider,
      model: generation.model,
    });
  }

  /** One line per cancel decision. Never the prompt, never a balance. */
  private logCancel(
    generationId: string,
    fromStatus: ImageGenerationStatus,
    outcome: ImageCancelOutcome,
    holdReleased: boolean,
    providerCancel: string,
  ): void {
    this.logger.log(
      `imageCancel generationId=${generationId} fromStatus=${fromStatus} outcome=${outcome} holdReleased=${String(holdReleased)} providerCancel=${providerCancel}`,
    );
  }

  /**
   * The asset row for a stored image. The paid hold is still OPEN here; when
   * this fails the hold is RELEASED and the attempt fails as
   * IMAGE_STORAGE_FAILED (chain-terminal: storage is shared, so another
   * provider would lose its image the same way). Null when the row was
   * CANCELLED before FINALIZING could be written — no asset is created.
   */
  private async persistAsset(
    generationId: string,
    generation: ImageGenerationRecord,
    result: GenerateImageResult,
  ): Promise<ImageGenerationAssetRecord | null> {
    try {
      const finalizing = await this.transitionStatus(
        generationId,
        'FINALIZING',
        generation.provider,
        generation.model,
      );
      if (!finalizing) {
        return null;
      }
      const downloadUrl = `/api/v1/files/download/${result.fileId}`;
      return await this.repository.createAsset({
        generationId,
        storageKey: result.fileId,
        url: downloadUrl,
        downloadUrl,
        mimeType: 'image/png',
        sizeBytes: undefined,
      });
    } catch (error: unknown) {
      await this.executionManager.releaseUnpersisted(result.settlement);
      const detail = error instanceof Error ? error.message : 'unknown error';
      this.logger.error(`persistAsset: asset row not written id=${generationId} — ${detail}`);
      throw imageFailure(ImageFailureCode.STORAGE_FAILED);
    }
  }

  /**
   * Forwards a local runtime's progress envelope to the generation's existing
   * SSE stream as the stage plus observed metrics. Not persisted: the event
   * log keeps status transitions, and a node-by-node trace would be write
   * traffic nobody reads after the job ends.
   */
  private publishProgress(
    generation: ImageGenerationRecord,
    event: ClawRuntimeProgressEvent,
  ): void {
    this.eventsService.publish({
      generationId: generation.id,
      status: 'GENERATING',
      provider: generation.provider,
      model: generation.model,
      runtimeProgress: toImageProgressSnapshot(event),
    });
  }

  private async publishCompletionEvents(
    generationId: string,
    generation: ImageGenerationRecord,
    completedGen: ImageGenerationRecord,
    asset: {
      id: string;
      url: string;
      downloadUrl: string;
      mimeType: string;
      width: number | null;
      height: number | null;
      sizeBytes: number | null;
    },
    result: { fileId: string; latencyMs: number },
  ): Promise<void> {
    const assetSummary = {
      id: asset.id,
      url: asset.url,
      downloadUrl: asset.downloadUrl,
      mimeType: asset.mimeType,
      width: asset.width,
      height: asset.height,
      sizeBytes: asset.sizeBytes,
    };

    await this.repository.createEvent({
      generationId,
      status: 'COMPLETED',
      payloadJson: { assets: [assetSummary] },
    });

    this.eventsService.publish({
      generationId,
      status: 'COMPLETED',
      provider: completedGen.provider,
      model: completedGen.model,
      assets: [assetSummary],
    });

    void this.rabbitMQ.publish('image.generated', {
      generationId,
      userId: generation.userId,
      threadId: generation.threadId,
      provider: generation.provider,
      model: generation.model,
      fileId: result.fileId,
      prompt: generation.prompt,
      latencyMs: result.latencyMs,
    });
  }

  /**
   * Lands a failed attempt in a stored, visible state.
   *
   * A generation job is fire-and-forget (`void this.processJobWithFallback(…)`),
   * so this row and the SSE event it publishes are the ONLY places a failure can
   * become visible — there is no HTTP response left to carry a 402. A refused
   * reservation that only ever reached the log would show the user the generic
   * "please try again", and the retry it invites is refused identically.
   *
   * In AUTO mode the successor is spawned BETWEEN storing the failure and
   * publishing it, so the FAILED event already carries `supersededById`.
   */
  private async handleProcessJobFailure(
    generationId: string,
    generation: ImageGenerationRecord,
    error: unknown,
    spawnSuccessor?: ImageSuccessorSpawner,
  ): Promise<ImageAttemptEnd> {
    if (isImageCancelledError(error)) {
      // execute() already released any hold before throwing.
      this.discardCancelled(generation, ImageGenerationStatus.GENERATING, false);
      return { outcome: ImageGenerationMetricOutcome.CANCELLED };
    }
    const errorMsg = error instanceof Error ? error.message : 'Unknown error';
    const described = describeImageFailure(error);
    const failed = await this.repository.updateStatus(generationId, 'FAILED', {
      errorCode: described.errorCode,
      errorMessage: described.errorMessage,
      completedAt: new Date(),
    });
    if (failed === null) {
      // Cancelled while the call was failing (a local interrupt ends that way):
      // the provider-error path already released the hold; no FAILED, no
      // image.failed, no AUTO successor.
      this.discardCancelled(generation, ImageGenerationStatus.GENERATING, false);
      return { outcome: ImageGenerationMetricOutcome.CANCELLED };
    }
    this.logger.error(
      `image_generation.failed id=${generationId} code=${described.errorCode}: ${errorMsg}`,
    );

    await this.repository.createEvent({
      generationId,
      status: 'FAILED',
      payloadJson: { errorCode: described.errorCode, errorMessage: errorMsg },
    });

    const successorId = await this.spawnSafely(spawnSuccessor, failed, described);
    this.publishFailure(generationId, generation, described, errorMsg, successorId);
    return successorId === undefined
      ? { outcome: ImageGenerationMetricOutcome.FAILED }
      : { outcome: ImageGenerationMetricOutcome.SUPERSEDED, successorId };
  }

  /** A spawn that throws must not swallow the failure it was answering. */
  private async spawnSafely(
    spawnSuccessor: ImageSuccessorSpawner | undefined,
    failed: ImageGenerationRecord,
    described: ImageFailureDescription,
  ): Promise<string | undefined> {
    if (!spawnSuccessor) {
      return undefined;
    }
    try {
      return await spawnSuccessor(failed, described);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'unknown error';
      this.logger.error(`spawnSuccessor: could not continue ${failed.id} — ${msg}`);
      return undefined;
    }
  }

  private publishFailure(
    generationId: string,
    generation: ImageGenerationRecord,
    described: ImageFailureDescription,
    rawErrorMessage: string,
    supersededById: string | undefined,
  ): void {
    this.eventsService.publish({
      generationId,
      status: 'FAILED',
      provider: generation.provider,
      model: generation.model,
      errorCode: described.errorCode,
      errorMessage: described.errorMessage,
      ...(supersededById === undefined ? {} : { supersededById }),
    });

    // `supersededById` rides the bus event too (optional, additive): an AUTO
    // attempt that failed and handed off is not a terminal failure, and a
    // consumer can tell the two apart without reading image-service's rows.
    const failedEvent: ImageFailedPayload = {
      generationId,
      userId: generation.userId,
      provider: generation.provider,
      model: generation.model,
      prompt: generation.prompt,
      errorCode: described.errorCode,
      errorMessage: rawErrorMessage,
      timestamp: new Date().toISOString(),
      ...(supersededById === undefined ? {} : { supersededById }),
    };
    void this.rabbitMQ.publish(EventPattern.IMAGE_FAILED, failedEvent);
  }

  private async transitionStatus(
    generationId: string,
    status: ImageGenerationStatus,
    provider: string,
    model: string,
  ): Promise<boolean> {
    const extra = status === 'STARTING' ? { startedAt: new Date() } : {};
    // Null = the row is CANCELLED; the transition (and its event) never happens.
    const updated = await this.repository.updateStatus(generationId, status, extra);
    if (updated === null) {
      return false;
    }
    await this.repository.createEvent({ generationId, status });
    this.eventsService.publish({ generationId, status, provider, model });
    return true;
  }
}
