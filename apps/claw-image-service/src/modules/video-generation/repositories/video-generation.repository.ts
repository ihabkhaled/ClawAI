import { and, not } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { VideoAssetRole, VideoGenerationStatus } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  OMNI_OPERATION_PREFIX,
  OUTPUT_ASSETS_WHERE,
  VIDEO_ACTIVE_STATUSES,
} from '../constants/video-generation.constants';
import type {
  CreateVideoGenerationData,
  VideoGenerationRecord,
  VideoStaleJobRecord,
} from '../types/video-generation.types';

@Injectable()
export class VideoGenerationRepository {
  private readonly generations;

  constructor(private readonly prisma: PrismaService) {
    this.generations = prisma.orm.public.VideoGeneration.include('assets', (assets) =>
      assets.where(OUTPUT_ASSETS_WHERE).orderBy((asset) => asset.createdAt.asc()),
    );
  }

  async create(data: CreateVideoGenerationData): Promise<VideoGenerationRecord> {
    return this.generations.create(data);
  }

  /**
   * THE one place a row takes over from another: an AUTO fallback attempt or a
   * user's retry. One transaction creates the successor and points the
   * predecessor at it, so a reader following `supersededById` can never land on a
   * row that does not exist yet.
   */
  async createSuccessor(
    predecessorId: string,
    data: CreateVideoGenerationData,
  ): Promise<VideoGenerationRecord> {
    return this.prisma.transaction(async (tx) => {
      const successor = await tx.orm.public.VideoGeneration.include('assets', (assets) =>
        assets.where(OUTPUT_ASSETS_WHERE).orderBy((asset) => asset.createdAt.asc()),
      ).create(data);
      requireRow(
        await tx.orm.public.VideoGeneration.where({ id: predecessorId }).updateFirst({
          supersededById: successor.id,
        }),
        'VideoGeneration',
      );
      return successor;
    });
  }

  async findById(id: string): Promise<VideoGenerationRecord | null> {
    return this.generations.where({ id }).first();
  }

  /** STARTING, with the start time. Only while the row is still QUEUED. */
  async markStarting(id: string): Promise<boolean> {
    const result = await this.prisma.orm.public.VideoGeneration.where({
      id,
      status: VideoGenerationStatus.QUEUED,
    }).updateAndCount({ status: VideoGenerationStatus.STARTING, startedAt: new Date() });
    return result > 0;
  }

  /** Moves an ACTIVE row to `status`; a cancelled or finished row is never revived. */
  async advance(id: string, status: VideoGenerationStatus): Promise<boolean> {
    const result = await this.prisma.orm.public.VideoGeneration.where({ id })
      .where((generation) => generation.status.in([...VIDEO_ACTIVE_STATUSES]))
      .updateAndCount({ status });
    return result > 0;
  }

  /** Never revives a cancelled row: Omni's start blocks, so a Stop can land before this write. */
  async setOperation(id: string, operationId: string): Promise<void> {
    await this.prisma.orm.public.VideoGeneration.where({ id })
      .where((generation) => generation.status.in([...VIDEO_ACTIVE_STATUSES]))
      .updateAndCount({
        providerOperationId: operationId,
        status: VideoGenerationStatus.GENERATING,
      });
  }

  async setReservation(id: string, reservationId: string): Promise<void> {
    requireRow(
      await this.prisma.orm.public.VideoGeneration.where({ id }).updateFirst({
        paygReservationId: reservationId,
      }),
      'VideoGeneration',
    );
  }

  async addOutputAsset(input: {
    generationId: string;
    storageKey: string;
    mimeType: string;
    sizeBytes: number;
    durationSeconds: number;
  }): Promise<void> {
    const downloadUrl = `/api/v1/files/download/${input.storageKey}`;
    await this.prisma.orm.public.VideoGenerationAsset.create({
      generationId: input.generationId,
      storageKey: input.storageKey,
      url: downloadUrl,
      downloadUrl,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      durationSeconds: input.durationSeconds,
      role: VideoAssetRole.OUTPUT,
    });
  }

  /** COMPLETED, but only while the row is still ACTIVE (a cancel wins the race). */
  async complete(id: string, latencyMs: number): Promise<boolean> {
    const result = await this.prisma.orm.public.VideoGeneration.where({ id })
      .where((generation) => generation.status.in([...VIDEO_ACTIVE_STATUSES]))
      .updateAndCount({
        status: VideoGenerationStatus.COMPLETED,
        completedAt: new Date(),
        latencyMs,
        paygReservationId: null,
      });
    return result > 0;
  }

  async fail(
    id: string,
    status: typeof VideoGenerationStatus.FAILED | typeof VideoGenerationStatus.TIMED_OUT,
    errorCode: string,
    errorMessage: string,
  ): Promise<boolean> {
    const result = await this.prisma.orm.public.VideoGeneration.where({ id })
      .where((generation) => generation.status.in([...VIDEO_ACTIVE_STATUSES]))
      .updateAndCount({
        status,
        errorCode,
        errorMessage,
        completedAt: new Date(),
        paygReservationId: null,
      });
    return result > 0;
  }

  /** CANCELLED, only while ACTIVE. Returns whether this call cancelled it. */
  async cancelIfActive(id: string): Promise<boolean> {
    const result = await this.prisma.orm.public.VideoGeneration.where({ id })
      .where((generation) => generation.status.in([...VIDEO_ACTIVE_STATUSES]))
      .updateAndCount({ status: VideoGenerationStatus.CANCELLED, completedAt: new Date() });
    return result > 0;
  }

  async isCancelled(id: string): Promise<boolean> {
    const row = await this.prisma.orm.public.VideoGeneration.where({ id }).select('status').first();
    return row?.status === VideoGenerationStatus.CANCELLED;
  }

  async linkAssistantMessage(
    id: string,
    userId: string,
    assistantMessageId: string,
  ): Promise<number> {
    const result = await this.prisma.orm.public.VideoGeneration.where({
      id,
      userId,
    }).updateAndCount({ assistantMessageId });
    return result;
  }

  /** TIMED_OUT, only while still ACTIVE and untouched since `cutoff` (a live write wins). */
  async timeOutIfStale(
    id: string,
    cutoff: Date,
    failure: { errorCode: string; errorMessage: string },
  ): Promise<boolean> {
    const result = await this.prisma.orm.public.VideoGeneration.where({ id })
      .where((generation) =>
        and(generation.status.in([...VIDEO_ACTIVE_STATUSES]), generation.updatedAt.lt(cutoff)),
      )
      .updateAndCount({
        status: VideoGenerationStatus.TIMED_OUT,
        errorCode: failure.errorCode,
        errorMessage: failure.errorMessage,
        completedAt: new Date(),
        paygReservationId: null,
      });
    return result > 0;
  }

  async findStale(updatedBefore: Date): Promise<VideoStaleJobRecord[]> {
    return this.prisma.orm.public.VideoGeneration.where((generation) =>
      and(generation.status.in([...VIDEO_ACTIVE_STATUSES]), generation.updatedAt.lt(updatedBefore)),
    )
      .select('id', 'paygReservationId', 'providerOperationId', 'startedAt')
      .limit(100)
      .all();
  }

  /** Running rows quiet since `quietBefore` whose job the vendor keeps (see `isResumableVideoRow`). */
  async findResumable(quietBefore: Date): Promise<VideoGenerationRecord[]> {
    return this.generations
      .where((generation) =>
        and(
          generation.status.in([...VIDEO_ACTIVE_STATUSES]),
          generation.updatedAt.lt(quietBefore),
          generation.providerOperationId.isNotNull(),
          not(generation.providerOperationId.like(`${OMNI_OPERATION_PREFIX}%`)),
        ),
      )
      .limit(100)
      .all();
  }

  /** Takes a quiet row over. One conditional write, so of two copies of the service only one wins. */
  async claim(id: string, quietBefore: Date): Promise<boolean> {
    const result = await this.prisma.orm.public.VideoGeneration.where({ id })
      .where((generation) =>
        and(generation.status.in([...VIDEO_ACTIVE_STATUSES]), generation.updatedAt.lt(quietBefore)),
      )
      .updateAndCount({ updatedAt: new Date() });
    return result > 0;
  }

  /** The heartbeat of a running job. A finished or cancelled row is left as it is. */
  async touch(id: string): Promise<void> {
    await this.prisma.orm.public.VideoGeneration.where({ id })
      .where((generation) => generation.status.in([...VIDEO_ACTIVE_STATUSES]))
      .updateAndCount({ updatedAt: new Date() });
  }
}
