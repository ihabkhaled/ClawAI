import { Injectable } from '@nestjs/common';
import {
  type FileFormat,
  type FileGenerationKind,
  type FileGenerationStatus,
  Prisma,
} from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  FILE_ALLOWANCE_FEATURES,
  FINISHED_STATUSES,
  RUNNING_STATUSES,
} from '../constants/file-generation-queue.constants';
import {
  type FileAllowanceFeature,
  type PendingReservation,
  type TokenHoldPayload,
} from '../types/file-generation-queue.types';
import {
  type FileGenerationAssetRecord,
  type FileGenerationListRow,
  type FileGenerationRecord,
  type QueuedJob,
} from '../types/file-generation.types';

@Injectable()
export class FileGenerationRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The job and its first events are one write: no job runs without its allowance hold. */
  async create(
    data: {
      userId: string;
      threadId?: string;
      userMessageId?: string;
      assistantMessageId?: string;
      prompt: string;
      content: string;
      format: FileFormat;
      kind: FileGenerationKind;
      renderOptions?: Prisma.InputJsonValue;
      filename?: string;
      title?: string;
      description?: string;
      provider: string;
      model: string;
    },
    events: readonly Prisma.InputJsonObject[] = [],
  ): Promise<FileGenerationRecord> {
    return this.prisma.fileGeneration.create({
      data: {
        ...data,
        status: 'QUEUED',
        events: { create: events.map((payloadJson) => ({ status: 'QUEUED', payloadJson })) },
      },
      include: { assets: true },
    });
  }

  async findById(id: string): Promise<FileGenerationRecord | null> {
    return this.prisma.fileGeneration.findUnique({
      where: { id },
      include: { assets: true },
    });
  }

  /** The owner's list: never reads what the file was made from. */
  async findByUserId(
    userId: string,
    page: number,
    limit: number,
  ): Promise<FileGenerationListRow[]> {
    return this.prisma.fileGeneration.findMany({
      where: { userId },
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: { assets: true },
      omit: { content: true, renderOptions: true },
    });
  }

  async countByUserId(userId: string): Promise<number> {
    return this.prisma.fileGeneration.count({ where: { userId } });
  }

  /**
   * The queue is the table. One conditional update takes a waiting job, so two instances can never
   * both run it. `startedAt` then names this attempt.
   */
  async claim(id: string, startedAt: Date): Promise<boolean> {
    const result = await this.prisma.fileGeneration.updateMany({
      where: { id, status: 'QUEUED' },
      data: { status: 'STARTING', startedAt },
    });
    return result.count === 1;
  }

  /** Moves a job only if this attempt still holds it; false once it was swept or retried. */
  async transitionAttempt(
    id: string,
    startedAt: Date,
    status: FileGenerationStatus,
    extra: {
      errorCode?: string;
      errorMessage?: string;
      errorParams?: Prisma.InputJsonValue;
      lossNotes?: string[];
      resultInfo?: Prisma.InputJsonValue;
      completedAt?: Date;
      latencyMs?: number;
    } = {},
  ): Promise<boolean> {
    const result = await this.prisma.fileGeneration.updateMany({
      where: { id, startedAt, status: { in: RUNNING_STATUSES } },
      data: { status, ...extra },
    });
    return result.count === 1;
  }

  /** Puts a job this server is running back in the queue; false once the attempt lost it. */
  async releaseAttempt(id: string, startedAt: Date): Promise<boolean> {
    const result = await this.prisma.fileGeneration.updateMany({
      where: { id, startedAt, status: { in: RUNNING_STATUSES } },
      data: { status: 'QUEUED', startedAt: null },
    });
    return result.count === 1;
  }

  /**
   * Puts a finished job back in the queue; false when it is not in one of `from`. Its events are
   * written in the same transaction, so a sweep never sees the hold of a retry on a failed job.
   */
  async requeue(
    id: string,
    from: FileGenerationStatus[],
    events: readonly Prisma.InputJsonObject[] = [],
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.fileGeneration.updateMany({
        where: { id, status: { in: from } },
        data: {
          status: 'QUEUED',
          errorCode: null,
          errorMessage: null,
          errorParams: Prisma.DbNull,
          lossNotes: [],
          resultInfo: Prisma.DbNull,
          startedAt: null,
          completedAt: null,
        },
      });
      if (count === 1 && events.length > 0) {
        await tx.fileGenerationEvent.createMany({
          data: events.map((payloadJson) => ({ generationId: id, status: 'QUEUED', payloadJson })),
        });
      }
      return count === 1;
    });
  }

  /** The job that has waited longest among `kinds`. */
  async findNextQueued(kinds: FileGenerationKind[]): Promise<QueuedJob | null> {
    return this.prisma.fileGeneration.findFirst({
      where: { status: 'QUEUED', kind: { in: kinds } },
      select: { id: true, kind: true },
      orderBy: { updatedAt: 'asc' },
    });
  }

  /** Ids of jobs in `statuses` (and `kinds`, when given) that nothing has touched since `before`. */
  async findStaleIds(
    statuses: FileGenerationStatus[],
    before: Date,
    take: number,
    kinds?: FileGenerationKind[],
  ): Promise<string[]> {
    const rows = await this.prisma.fileGeneration.findMany({
      where: {
        status: { in: statuses },
        updatedAt: { lt: before },
        ...(kinds === undefined ? {} : { kind: { in: kinds } }),
      },
      select: { id: true },
      orderBy: { updatedAt: 'asc' },
      take,
    });
    return rows.map((row) => row.id);
  }

  /** Changes a job only if it is still stale, so one that moved on is left alone. */
  async transitionStale(
    id: string,
    statuses: FileGenerationStatus[],
    before: Date,
    data: Prisma.FileGenerationUpdateManyMutationInput,
  ): Promise<boolean> {
    const result = await this.prisma.fileGeneration.updateMany({
      where: { id, status: { in: statuses }, updatedAt: { lt: before } },
      data,
    });
    return result.count === 1;
  }

  async countActiveByUser(userId: string): Promise<number> {
    return this.prisma.fileGeneration.count({
      where: { userId, status: { in: ['QUEUED', ...RUNNING_STATUSES] } },
    });
  }

  /** How many of the job's events carry `flag: true` (retried, requeued). */
  async countFlaggedEvents(generationId: string, flag: string): Promise<number> {
    return this.prisma.fileGenerationEvent.count({
      where: { generationId, payloadJson: { path: [flag], equals: true } },
    });
  }

  /** What the job's newest hold was reserved as; null when it never had one. */
  async findReservationFeature(
    generationId: string,
  ): Promise<{ feature: FileAllowanceFeature | undefined } | null> {
    const event = await this.prisma.fileGenerationEvent.findFirst({
      where: { generationId, payloadJson: { path: ['reservationId'], string_starts_with: '' } },
      select: { payloadJson: true },
      orderBy: { createdAt: 'desc' },
    });
    return event === null ? null : { feature: this.featureOf(event.payloadJson) };
  }

  /** The user's newest job that holds, or held, this reservation. */
  async findByReservation(
    userId: string,
    reservationId: string,
  ): Promise<FileGenerationRecord | null> {
    return this.prisma.fileGeneration.findFirst({
      where: {
        userId,
        events: { some: { payloadJson: { path: ['reservationId'], equals: reservationId } } },
      },
      include: { assets: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  /** Writes a token reservation down before it is taken; returns the event that carries it. */
  async openTokenHold(generationId: string, payloadJson: TokenHoldPayload): Promise<string> {
    const { id } = await this.prisma.fileGenerationEvent.create({
      data: { generationId, status: 'CONVERTING', payloadJson },
      select: { id: true },
    });
    return id;
  }

  async findOpenTokenHolds(
    generationId: string,
  ): Promise<Array<{ eventId: string; payload: TokenHoldPayload }>> {
    const events = await this.prisma.fileGenerationEvent.findMany({
      where: { generationId, payloadJson: { path: ['tokensOpen'], equals: true } },
      select: { id: true, payloadJson: true },
      orderBy: { createdAt: 'asc' },
    });
    return events.map(({ id, payloadJson }) => ({
      eventId: id,
      payload: payloadJson as unknown as TokenHoldPayload,
    }));
  }

  async hasReservation(generationId: string, reservationId: string): Promise<boolean> {
    const found = await this.prisma.fileGenerationEvent.findFirst({
      where: { generationId, payloadJson: { path: ['reservationId'], equals: reservationId } },
      select: { id: true },
    });
    return found !== null;
  }

  /** Oldest first, so the last one belongs to the newest attempt. */
  async findPendingReservations(generationId: string): Promise<PendingReservation[]> {
    const events = await this.prisma.fileGenerationEvent.findMany({
      where: { generationId, payloadJson: { path: ['pending'], equals: true } },
      select: { id: true, payloadJson: true },
      orderBy: { createdAt: 'asc' },
    });
    return events.flatMap(({ id, payloadJson }) => {
      const payload = Object(payloadJson) as Prisma.JsonObject;
      const reservationId = payload['reservationId'];
      return typeof reservationId === 'string'
        ? [
            {
              eventId: id,
              reservationId,
              feature: this.featureOf(payloadJson),
              delivered: payload['delivered'] === true,
              turnedAway: payload['turnedAway'] === true,
            },
          ]
        : [];
    });
  }

  private featureOf(payloadJson: Prisma.JsonValue): FileAllowanceFeature | undefined {
    const { feature } = Object(payloadJson) as Prisma.JsonObject;
    return FILE_ALLOWANCE_FEATURES.find((known) => known === feature);
  }

  /** Finished jobs with a file hold, or a token hold, that was never settled (crash, or auth unreachable). */
  async findUnsettledGenerationIds(take: number, flag = 'pending'): Promise<string[]> {
    const events = await this.prisma.fileGenerationEvent.findMany({
      where: {
        payloadJson: { path: [flag], equals: true },
        generation: { status: { in: FINISHED_STATUSES } },
      },
      select: { generationId: true },
      distinct: ['generationId'],
      orderBy: { createdAt: 'desc' },
      take,
    });
    return events.map((event) => event.generationId);
  }

  async updateEventPayload(eventId: string, payloadJson: Prisma.InputJsonValue): Promise<void> {
    await this.prisma.fileGenerationEvent.update({
      where: { id: eventId },
      data: { payloadJson },
    });
  }

  async deleteAsset(id: string): Promise<void> {
    await this.prisma.fileGenerationAsset.deleteMany({ where: { id } });
  }

  async createEvent(data: {
    generationId: string;
    status: FileGenerationStatus;
    payloadJson?: Prisma.InputJsonValue;
  }): Promise<void> {
    await this.prisma.fileGenerationEvent.create({ data });
  }

  async createAsset(
    data: Prisma.FileGenerationAssetUncheckedCreateInput,
  ): Promise<FileGenerationAssetRecord> {
    return this.prisma.fileGenerationAsset.create({ data });
  }

  async setAssetUrls(id: string, url: string): Promise<FileGenerationAssetRecord> {
    return this.prisma.fileGenerationAsset.update({
      where: { id },
      data: { url, downloadUrl: url },
    });
  }

  async findAsset(
    generationId: string,
    assetId: string,
  ): Promise<FileGenerationAssetRecord | null> {
    return this.prisma.fileGenerationAsset.findFirst({ where: { id: assetId, generationId } });
  }

  /** Assets whose time is up and whose bytes are still stored. */
  async findExpiredAssets(now: Date, take: number): Promise<FileGenerationAssetRecord[]> {
    return this.prisma.fileGenerationAsset.findMany({
      where: { expiresAt: { lte: now }, expiredAt: null },
      take,
      orderBy: { expiresAt: 'asc' },
    });
  }

  async markAssetExpired(id: string, now: Date): Promise<void> {
    await this.prisma.fileGenerationAsset.update({ where: { id }, data: { expiredAt: now } });
  }
}
