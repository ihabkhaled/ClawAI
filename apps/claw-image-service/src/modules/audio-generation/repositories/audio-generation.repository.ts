import { and } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { AudioGenerationStatus } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { AUDIO_ACTIVE_STATUSES } from '../constants/audio-generation.constants';
import type {
  AudioAnswer,
  AudioGenerationRecord,
  AudioStaleJobRecord,
  CreateAudioGenerationData,
} from '../types/audio-generation.types';

@Injectable()
export class AudioGenerationRepository {
  private readonly generations;

  constructor(private readonly prisma: PrismaService) {
    this.generations = prisma.orm.public.AudioGeneration.include('assets', (assets) =>
      assets.orderBy((asset) => asset.createdAt.asc()),
    );
  }

  async create(data: CreateAudioGenerationData): Promise<AudioGenerationRecord> {
    return this.generations.create(data);
  }

  /**
   * THE one place a row takes over from another (a user's retry). One transaction
   * creates the successor and points the predecessor at it, so a reader following
   * `supersededById` can never land on a row that does not exist yet.
   */
  async createSuccessor(
    predecessorId: string,
    data: CreateAudioGenerationData,
  ): Promise<AudioGenerationRecord> {
    return this.prisma.transaction(async (tx) => {
      const successor = await tx.orm.public.AudioGeneration.include('assets', (assets) =>
        assets.orderBy((asset) => asset.createdAt.asc()),
      ).create(data);
      requireRow(
        await tx.orm.public.AudioGeneration.where({ id: predecessorId }).updateFirst({
          supersededById: successor.id,
        }),
        'AudioGeneration',
      );
      return successor;
    });
  }

  async findById(id: string): Promise<AudioGenerationRecord | null> {
    return this.generations.where({ id }).first();
  }

  /** RUNNING, with the start time. Only while the row is still QUEUED. */
  async markRunning(id: string): Promise<boolean> {
    const result = await this.prisma.orm.public.AudioGeneration.where({
      id,
      status: AudioGenerationStatus.QUEUED,
    }).updateAndCount({ status: AudioGenerationStatus.RUNNING, startedAt: new Date() });
    return result > 0;
  }

  async setReservation(id: string, reservationId: string): Promise<void> {
    requireRow(
      await this.prisma.orm.public.AudioGeneration.where({ id }).updateFirst({
        paygReservationId: reservationId,
      }),
      'AudioGeneration',
    );
  }

  async addOutputAsset(input: {
    generationId: string;
    storageKey: string;
    mimeType: string;
    sizeBytes: number;
    durationSeconds: number | null;
  }): Promise<void> {
    const downloadUrl = `/api/v1/files/download/${input.storageKey}`;
    await this.prisma.orm.public.AudioGenerationAsset.create({
      generationId: input.generationId,
      storageKey: input.storageKey,
      url: downloadUrl,
      downloadUrl,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      durationSeconds: input.durationSeconds,
    });
  }

  /** COMPLETED with who answered, but only while the row is still ACTIVE (a cancel wins the race). */
  async complete(id: string, latencyMs: number, answered: AudioAnswer): Promise<boolean> {
    const result = await this.prisma.orm.public.AudioGeneration.where({ id })
      .where((generation) => generation.status.in([...AUDIO_ACTIVE_STATUSES]))
      .updateAndCount({
        status: AudioGenerationStatus.COMPLETED,
        completedAt: new Date(),
        latencyMs,
        paygReservationId: null,
        answeredProvider: answered.provider,
        answeredModel: answered.model,
        answeredVoice: answered.voice,
      });
    return result > 0;
  }

  async fail(
    id: string,
    status: typeof AudioGenerationStatus.FAILED | typeof AudioGenerationStatus.TIMED_OUT,
    errorCode: string,
    errorMessage: string,
  ): Promise<boolean> {
    const result = await this.prisma.orm.public.AudioGeneration.where({ id })
      .where((generation) => generation.status.in([...AUDIO_ACTIVE_STATUSES]))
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
    const result = await this.prisma.orm.public.AudioGeneration.where({ id })
      .where((generation) => generation.status.in([...AUDIO_ACTIVE_STATUSES]))
      .updateAndCount({ status: AudioGenerationStatus.CANCELLED, completedAt: new Date() });
    return result > 0;
  }

  async isCancelled(id: string): Promise<boolean> {
    const row = await this.prisma.orm.public.AudioGeneration.where({ id }).select('status').first();
    return row?.status === AudioGenerationStatus.CANCELLED;
  }

  async linkAssistantMessage(
    id: string,
    userId: string,
    assistantMessageId: string,
  ): Promise<number> {
    const result = await this.prisma.orm.public.AudioGeneration.where({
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
    const result = await this.prisma.orm.public.AudioGeneration.where({ id })
      .where((generation) =>
        and(generation.status.in([...AUDIO_ACTIVE_STATUSES]), generation.updatedAt.lt(cutoff)),
      )
      .updateAndCount({
        status: AudioGenerationStatus.TIMED_OUT,
        errorCode: failure.errorCode,
        errorMessage: failure.errorMessage,
        completedAt: new Date(),
        paygReservationId: null,
      });
    return result > 0;
  }

  async findStale(updatedBefore: Date): Promise<AudioStaleJobRecord[]> {
    return this.prisma.orm.public.AudioGeneration.where((generation) =>
      and(generation.status.in([...AUDIO_ACTIVE_STATUSES]), generation.updatedAt.lt(updatedBefore)),
    )
      .select('id', 'paygReservationId')
      .limit(100)
      .all();
  }
}
