import { and } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import {
  ImageAssetRole,
  type ImageGenerationCreateInput,
  ImageGenerationStatus,
} from '../../../generated/prisma';
import type { InputJsonValue } from '../../../common/types/database-json.types';
import { IMAGE_ACTIVE_STATUSES } from '../constants/image-cancel.constants';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { IMAGE_OUTPUT_ASSETS_WHERE } from '../constants/image-supersession.constants';
import {
  type CreateImageGenerationData,
  type ImageGenerationAssetRecord,
  type ImageGenerationRecord,
  type ImageReferenceAssetInput,
} from '../types/image-generation.types';
import { type ImageStaleJobRecord } from '../types/image-stale-recovery.types';
import { IMAGE_STALE_JOB_SELECT } from '../constants/image-stale-recovery.constants';

@Injectable()
export class ImageGenerationRepository {
  /** Generations as every response reads them: with the pictures they produced. */
  private readonly generations;

  constructor(private readonly prisma: PrismaService) {
    this.generations = prisma.orm.public.ImageGeneration.include('assets', (assets) =>
      assets.where(IMAGE_OUTPUT_ASSETS_WHERE),
    );
  }

  async create(data: CreateImageGenerationData): Promise<ImageGenerationRecord> {
    return this.generations.create(this.toCreateInput(data));
  }

  /**
   * THE one place a row takes over from another: an AUTO fallback attempt or
   * a user's retry-alternate.
   *
   * One transaction creates the successor, points the predecessor at it and
   * carries the stored reference image across, so a reader following
   * `supersededById` can never land on a row that does not exist yet, and a
   * retry of the successor still has the image it was asked to edit.
   */
  async createSuccessor(
    predecessorId: string,
    data: CreateImageGenerationData,
  ): Promise<ImageGenerationRecord> {
    return this.prisma.transaction(async (tx) => {
      const successor = await tx.orm.public.ImageGeneration.include('assets', (assets) =>
        assets.where(IMAGE_OUTPUT_ASSETS_WHERE),
      ).create(this.toCreateInput(data));
      requireRow(
        await tx.orm.public.ImageGeneration.where({ id: predecessorId }).updateFirst({
          supersededById: successor.id,
        }),
        'ImageGeneration',
      );
      // The reference AND its mask travel together: an edit retried without
      // its mask would change pixels the user had protected.
      const inputs = await tx.orm.public.ImageGenerationAsset.where({ generationId: predecessorId })
        .where((asset) => asset.role.in([ImageAssetRole.REFERENCE, ImageAssetRole.MASK]))
        .orderBy([(asset) => asset.createdAt.asc(), (asset) => asset.id.asc()])
        .all();
      for (const input of inputs) {
        await tx.orm.public.ImageGenerationAsset.create({
          generationId: successor.id,
          role: input.role,
          storageKey: input.storageKey,
          url: input.url,
          downloadUrl: input.downloadUrl,
          mimeType: input.mimeType,
        });
      }
      return successor;
    });
  }

  async findById(id: string): Promise<ImageGenerationRecord | null> {
    return this.generations.where({ id }).first();
  }

  async findByUserId(
    userId: string,
    page: number,
    limit: number,
  ): Promise<ImageGenerationRecord[]> {
    return this.generations
      .where({ userId })
      .orderBy((generation) => generation.createdAt.desc())
      .offset((page - 1) * limit)
      .limit(limit)
      .all();
  }

  async countByUserId(userId: string): Promise<number> {
    return this.prisma.orm.public.ImageGeneration.where({ userId })
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  /**
   * Moves a row to `status` — unless the user CANCELLED it. CANCELLED is
   * absorbing: the conditional update never matches a cancelled row, so a
   * provider call that returns after the cancel cannot overwrite it with
   * FINALIZING / COMPLETED / FAILED, on this replica or any other. Returns null
   * when nothing was written (cancelled or missing). A retry of a CANCELLED
   * row goes to a successor row, never back through here.
   */
  async updateStatus(
    id: string,
    status: ImageGenerationStatus,
    extra?: {
      errorCode?: string;
      errorMessage?: string;
      revisedPrompt?: string;
      startedAt?: Date;
      completedAt?: Date;
      latencyMs?: number;
    },
  ): Promise<ImageGenerationRecord | null> {
    const count = await this.prisma.orm.public.ImageGeneration.where({ id })
      .where((generation) => generation.status.neq(ImageGenerationStatus.CANCELLED))
      .updateAndCount({ status, ...extra });
    return count === 0 ? null : this.findById(id);
  }

  /**
   * THE cancel write: CANCELLED only while the row is still running
   * (`IMAGE_ACTIVE_STATUSES`). One conditional statement, so of a cancel and a
   * completion racing on two replicas exactly one wins. Returns the cancelled
   * row, or null when it had already finished (or does not exist).
   */
  async cancelIfActive(id: string): Promise<ImageGenerationRecord | null> {
    const count = await this.prisma.orm.public.ImageGeneration.where({ id })
      .where((generation) => generation.status.in([...IMAGE_ACTIVE_STATUSES]))
      .updateAndCount({ status: ImageGenerationStatus.CANCELLED, completedAt: new Date() });
    return count === 0 ? null : this.findById(id);
  }

  /**
   * Records the PAYG hold the running attempt just took, so the stale-job
   * recovery can release it if this process dies before settling. Written only
   * while the row is still running; a row that already finished keeps its state.
   */
  async recordPaygReservation(id: string, reservationId: string): Promise<void> {
    await this.prisma.orm.public.ImageGeneration.where({ id })
      .where((generation) => generation.status.in([...IMAGE_ACTIVE_STATUSES]))
      .updateAndCount({ paygReservationId: reservationId });
  }

  /**
   * Running rows nobody has written since `cutoff` — the candidates the
   * stale-job recovery times out. Oldest first, bounded by `limit`.
   */
  async findStaleActive(cutoff: Date, limit: number): Promise<ImageStaleJobRecord[]> {
    return this.prisma.orm.public.ImageGeneration.where((generation) =>
      and(generation.status.in([...IMAGE_ACTIVE_STATUSES]), generation.updatedAt.lt(cutoff)),
    )
      .select(...IMAGE_STALE_JOB_SELECT)
      .orderBy((generation) => generation.updatedAt.asc())
      .limit(limit)
      .all();
  }

  /**
   * THE stale-job write: TIMED_OUT only while the row is STILL running and
   * STILL untouched since `cutoff`. One conditional statement, so a live
   * completion, failure or cancel that lands first wins and this is a no-op
   * (null). Returns the timed-out row.
   */
  async timeOutIfStale(
    id: string,
    cutoff: Date,
    failure: { errorCode: string; errorMessage: string },
  ): Promise<ImageGenerationRecord | null> {
    const count = await this.prisma.orm.public.ImageGeneration.where({ id })
      .where((generation) =>
        and(generation.status.in([...IMAGE_ACTIVE_STATUSES]), generation.updatedAt.lt(cutoff)),
      )
      .updateAndCount({
        status: ImageGenerationStatus.TIMED_OUT,
        errorCode: failure.errorCode,
        errorMessage: failure.errorMessage,
        completedAt: new Date(),
      });
    return count === 0 ? null : this.findById(id);
  }

  /** Current status only — the cheap read the execution path polls for a cancel. */
  async findStatus(id: string): Promise<ImageGenerationStatus | null> {
    const row = await this.prisma.orm.public.ImageGeneration.where({ id }).select('status').first();
    return row?.status ?? null;
  }

  /** Removes an OUTPUT asset written just before the row was found CANCELLED. */
  async deleteAsset(id: string): Promise<void> {
    await this.prisma.orm.public.ImageGenerationAsset.where({ id }).deleteAndCount();
  }

  async createEvent(data: {
    generationId: string;
    status: ImageGenerationStatus;
    payloadJson?: InputJsonValue;
  }): Promise<void> {
    await this.prisma.orm.public.ImageGenerationEvent.create(data);
  }

  async createAsset(data: {
    generationId: string;
    storageKey: string;
    url: string;
    downloadUrl: string;
    mimeType: string;
    width?: number;
    height?: number;
    sizeBytes?: number;
  }): Promise<ImageGenerationAssetRecord> {
    return this.prisma.orm.public.ImageGenerationAsset.create({
      ...data,
      role: ImageAssetRole.OUTPUT,
    });
  }

  /** Stores the user's reference image as a file-service id — never the bytes. */
  async createReferenceAsset(input: ImageReferenceAssetInput): Promise<ImageGenerationAssetRecord> {
    const url = `/api/v1/files/download/${input.fileId}`;
    return this.prisma.orm.public.ImageGenerationAsset.create({
      generationId: input.generationId,
      role: input.role ?? ImageAssetRole.REFERENCE,
      storageKey: input.fileId,
      url,
      downloadUrl: url,
      mimeType: input.mimeType,
    });
  }

  /**
   * Sets `assistantMessageId` on the owner's row only while it is unset, so a
   * late or repeated link can never overwrite the first one. Returns 0 or 1.
   */
  async setAssistantMessageIfUnset(
    id: string,
    userId: string,
    assistantMessageId: string,
  ): Promise<number> {
    const result = await this.prisma.orm.public.ImageGeneration.where({
      id,
      userId,
      assistantMessageId: null,
    }).updateAndCount({ assistantMessageId });
    return result;
  }

  /** The main reference: the first REFERENCE row the send stored. */
  async findReferenceAsset(generationId: string): Promise<ImageGenerationAssetRecord | null> {
    return this.prisma.orm.public.ImageGenerationAsset.where({
      generationId,
      role: ImageAssetRole.REFERENCE,
    })
      .orderBy([(asset) => asset.createdAt.asc(), (asset) => asset.id.asc()])
      .first();
  }

  /** The extra reference pictures, in the order they were stored; the main one is left out. */
  async findAdditionalReferenceAssets(
    generationId: string,
    mainAssetId: string,
  ): Promise<ImageGenerationAssetRecord[]> {
    return this.prisma.orm.public.ImageGenerationAsset.where({
      generationId,
      role: ImageAssetRole.REFERENCE,
    })
      .where((asset) => asset.id.neq(mainAssetId))
      .orderBy([(asset) => asset.createdAt.asc(), (asset) => asset.id.asc()])
      .all();
  }

  async findMaskAsset(generationId: string): Promise<ImageGenerationAssetRecord | null> {
    return this.prisma.orm.public.ImageGenerationAsset.where({
      generationId,
      role: ImageAssetRole.MASK,
    }).first();
  }

  async findActiveByThreadId(threadId: string): Promise<ImageGenerationRecord[]> {
    return this.generations
      .where({ threadId })
      .where((generation) => generation.status.in([...IMAGE_ACTIVE_STATUSES]))
      .orderBy((generation) => generation.createdAt.asc())
      .all();
  }

  private toCreateInput(data: CreateImageGenerationData): ImageGenerationCreateInput {
    return {
      userId: data.userId,
      threadId: data.threadId,
      userMessageId: data.userMessageId,
      assistantMessageId: data.assistantMessageId,
      prompt: data.prompt,
      originalPrompt: data.originalPrompt,
      provider: data.provider,
      model: data.model,
      width: data.width ?? 1024,
      height: data.height ?? 1024,
      quality: data.quality,
      style: data.style,
      status: 'QUEUED',
    };
  }
}
