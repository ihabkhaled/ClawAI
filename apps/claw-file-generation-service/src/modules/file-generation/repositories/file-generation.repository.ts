import { and } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import type {
  FileFormat,
  FileGeneration,
  FileGenerationAssetCreateInput,
  FileGenerationKind,
  FileGenerationStatus,
  FileGenerationUpdateInput,
} from '../../../generated/prisma';
import type {
  InputJsonValue,
  JsonObject,
  JsonValue,
} from '../../../common/types/database-json.types';
import { columnsWithout } from '../../../infrastructure/database/prisma/columns-without.utility';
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
  type FileGenerationUnlistedColumn,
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
      renderOptions?: InputJsonValue;
      filename?: string;
      title?: string;
      description?: string;
      provider: string;
      model: string;
    },
    events: readonly JsonObject[] = [],
  ): Promise<FileGenerationRecord> {
    const job = { ...data, status: 'QUEUED' as const };
    const jobs = this.prisma.orm.public.FileGeneration.include('assets');
    // Prisma refuses a nested create of no rows, so a job without events leaves the relation out.
    if (events.length === 0) return jobs.create(job);
    return jobs.create({
      ...job,
      events: (event) =>
        event.create(
          events.map((payload) => ({
            status: 'QUEUED' as const,
            payloadJson: payload as InputJsonValue,
          })),
        ),
    });
  }

  async findById(id: string): Promise<FileGenerationRecord | null> {
    return this.prisma.orm.public.FileGeneration.where({ id }).include('assets').first();
  }

  /** The owner's list: never reads what the file was made from. */
  async findByUserId(
    userId: string,
    page: number,
    limit: number,
  ): Promise<FileGenerationListRow[]> {
    return this.prisma.orm.public.FileGeneration.where({ userId })
      .select(
        ...columnsWithout<FileGeneration, FileGenerationUnlistedColumn>('FileGeneration', [
          'content',
          'renderOptions',
        ]),
      )
      .include('assets')
      .orderBy((generation) => generation.createdAt.desc())
      .offset((page - 1) * limit)
      .limit(limit)
      .all();
  }

  async countByUserId(userId: string): Promise<number> {
    return this.prisma.orm.public.FileGeneration.where({ userId })
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  /**
   * The queue is the table. One conditional update takes a waiting job, so two instances can never
   * both run it. `startedAt` then names this attempt.
   */
  async claim(id: string, startedAt: Date): Promise<boolean> {
    const result = await this.prisma.orm.public.FileGeneration.where({
      id,
      status: 'QUEUED',
    }).updateAndCount({ status: 'STARTING', startedAt });
    return result === 1;
  }

  /** Moves a job only if this attempt still holds it; false once it was swept or retried. */
  async transitionAttempt(
    id: string,
    startedAt: Date,
    status: FileGenerationStatus,
    extra: {
      errorCode?: string;
      errorMessage?: string;
      errorParams?: InputJsonValue;
      lossNotes?: string[];
      resultInfo?: InputJsonValue;
      completedAt?: Date;
      latencyMs?: number;
    } = {},
  ): Promise<boolean> {
    const result = await this.prisma.orm.public.FileGeneration.where({ id, startedAt })
      .where((generation) => generation.status.in(RUNNING_STATUSES))
      .updateAndCount({ status, ...extra });
    return result === 1;
  }

  /** Puts a job this server is running back in the queue; false once the attempt lost it. */
  async releaseAttempt(id: string, startedAt: Date): Promise<boolean> {
    const result = await this.prisma.orm.public.FileGeneration.where({ id, startedAt })
      .where((generation) => generation.status.in(RUNNING_STATUSES))
      .updateAndCount({ status: 'QUEUED', startedAt: null });
    return result === 1;
  }

  /**
   * Puts a finished job back in the queue; false when it is not in one of `from`. Its events are
   * written in the same transaction, so a sweep never sees the hold of a retry on a failed job.
   */
  async requeue(
    id: string,
    from: FileGenerationStatus[],
    events: readonly JsonObject[] = [],
  ): Promise<boolean> {
    return this.prisma.transaction(async (tx) => {
      const count = await tx.orm.public.FileGeneration.where({ id })
        .where((generation) => generation.status.in(from))
        .updateAndCount({
          status: 'QUEUED',
          errorCode: null,
          errorMessage: null,
          errorParams: null,
          lossNotes: [],
          resultInfo: null,
          startedAt: null,
          completedAt: null,
        });
      if (count === 1 && events.length > 0) {
        await tx.orm.public.FileGenerationEvent.createAndCount(
          events.map((payload) => ({
            generationId: id,
            status: 'QUEUED' as const,
            payloadJson: payload as InputJsonValue,
          })),
        );
      }
      return count === 1;
    });
  }

  /** The job that has waited longest among `kinds`. */
  async findNextQueued(kinds: FileGenerationKind[]): Promise<QueuedJob | null> {
    return this.prisma.orm.public.FileGeneration.where({ status: 'QUEUED' })
      .where((generation) => generation.kind.in(kinds))
      .select('id', 'kind')
      .orderBy((generation) => generation.updatedAt.asc())
      .first();
  }

  /** Ids of jobs in `statuses` (and `kinds`, when given) that nothing has touched since `before`. */
  async findStaleIds(
    statuses: FileGenerationStatus[],
    before: Date,
    take: number,
    kinds?: FileGenerationKind[],
  ): Promise<string[]> {
    const rows = await this.prisma.orm.public.FileGeneration.where((generation) =>
      and(generation.status.in(statuses), generation.updatedAt.lt(before)),
    )
      .with((query) =>
        kinds === undefined ? query : query.where((generation) => generation.kind.in(kinds)),
      )
      .select('id')
      .orderBy((generation) => generation.updatedAt.asc())
      .limit(take)
      .all();
    return rows.map((row) => row.id);
  }

  /** Changes a job only if it is still stale, so one that moved on is left alone. */
  async transitionStale(
    id: string,
    statuses: FileGenerationStatus[],
    before: Date,
    data: FileGenerationUpdateInput,
  ): Promise<boolean> {
    const result = await this.prisma.orm.public.FileGeneration.where({ id })
      .where((generation) => and(generation.status.in(statuses), generation.updatedAt.lt(before)))
      .updateAndCount(data);
    return result === 1;
  }

  async countActiveByUser(userId: string): Promise<number> {
    return this.prisma.orm.public.FileGeneration.where({ userId })
      .where((generation) => generation.status.in(['QUEUED', ...RUNNING_STATUSES]))
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  /** How many of the job's events carry `flag: true` (retried, requeued). */
  async countFlaggedEvents(generationId: string, flag: string): Promise<number> {
    const { total } = await this.prisma.orm.public.FileGenerationEvent.where({ generationId })
      .where((event, { fns }) =>
        fns.raw`(${event.payloadJson} -> ${flag}::text) = 'true'::jsonb`.returns('pg/bool@1'),
      )
      .aggregate((agg) => ({ total: agg.count() }));
    return total;
  }

  /** What the job's newest hold was reserved as; null when it never had one. */
  async findReservationFeature(
    generationId: string,
  ): Promise<{ feature: FileAllowanceFeature | undefined } | null> {
    const event = await this.prisma.orm.public.FileGenerationEvent.where({ generationId })
      .where((row, { fns }) =>
        fns.raw`jsonb_typeof(${row.payloadJson} -> 'reservationId') = 'string'`.returns(
          'pg/bool@1',
        ),
      )
      .select('payloadJson')
      .orderBy((row) => row.createdAt.desc())
      .first();
    return event === null ? null : { feature: this.featureOf(event.payloadJson) };
  }

  /** The user's newest job that holds, or held, this reservation. */
  async findByReservation(
    userId: string,
    reservationId: string,
  ): Promise<FileGenerationRecord | null> {
    return this.prisma.orm.public.FileGeneration.where({ userId })
      .where((generation) =>
        generation.events.some((event, { fns }) =>
          fns.raw`(${event.payloadJson} -> 'reservationId') = to_jsonb(${reservationId}::text)`.returns(
            'pg/bool@1',
          ),
        ),
      )
      .include('assets')
      .orderBy((generation) => generation.createdAt.desc())
      .first();
  }

  /** Writes a token reservation down before it is taken; returns the event that carries it. */
  async openTokenHold(generationId: string, payloadJson: TokenHoldPayload): Promise<string> {
    const { id } = await this.prisma.orm.public.FileGenerationEvent.select('id').create({
      generationId,
      status: 'CONVERTING',
      payloadJson,
    });
    return id;
  }

  async findOpenTokenHolds(
    generationId: string,
  ): Promise<Array<{ eventId: string; payload: TokenHoldPayload }>> {
    const events = await this.flaggedEvents(generationId, 'tokensOpen');
    return events.map(({ id, payloadJson }) => ({
      eventId: id,
      payload: payloadJson as unknown as TokenHoldPayload,
    }));
  }

  async hasReservation(generationId: string, reservationId: string): Promise<boolean> {
    const found = await this.prisma.orm.public.FileGenerationEvent.where({ generationId })
      .where((event, { fns }) =>
        fns.raw`(${event.payloadJson} -> 'reservationId') = to_jsonb(${reservationId}::text)`.returns(
          'pg/bool@1',
        ),
      )
      .select('id')
      .first();
    return found !== null;
  }

  /** Oldest first, so the last one belongs to the newest attempt. */
  async findPendingReservations(generationId: string): Promise<PendingReservation[]> {
    const events = await this.flaggedEvents(generationId, 'pending');
    return events.flatMap(({ id, payloadJson }) => {
      const payload = Object(payloadJson) as JsonObject;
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

  /** The job's events that carry `flag: true`, oldest first. */
  private async flaggedEvents(
    generationId: string,
    flag: string,
  ): Promise<Array<{ id: string; payloadJson: JsonValue }>> {
    return this.prisma.orm.public.FileGenerationEvent.where({ generationId })
      .where((event, { fns }) =>
        fns.raw`(${event.payloadJson} -> ${flag}::text) = 'true'::jsonb`.returns('pg/bool@1'),
      )
      .select('id', 'payloadJson')
      .orderBy((event) => event.createdAt.asc())
      .all();
  }

  private featureOf(payloadJson: JsonValue): FileAllowanceFeature | undefined {
    const { feature } = Object(payloadJson) as JsonObject;
    return FILE_ALLOWANCE_FEATURES.find((known) => known === feature);
  }

  /** Finished jobs with a file hold, or a token hold, that was never settled (crash, or auth unreachable). */
  async findUnsettledGenerationIds(take: number, flag = 'pending'): Promise<string[]> {
    const events = await this.prisma.orm.public.FileGenerationEvent.where((event, { fns }) =>
      fns.raw`(${event.payloadJson} -> ${flag}::text) = 'true'::jsonb`.returns('pg/bool@1'),
    )
      .where((event) =>
        event.generation.some((generation) => generation.status.in(FINISHED_STATUSES)),
      )
      .select('generationId')
      .distinct('generationId')
      .orderBy((event) => event.createdAt.desc())
      .limit(take)
      .all();
    return events.map((event) => event.generationId);
  }

  async updateEventPayload(
    eventId: string,
    payloadJson: InputJsonValue | TokenHoldPayload,
  ): Promise<void> {
    requireRow(
      await this.prisma.orm.public.FileGenerationEvent.where({ id: eventId }).updateFirst({
        payloadJson: payloadJson as InputJsonValue,
      }),
      'FileGenerationEvent',
    );
  }

  async deleteAsset(id: string): Promise<void> {
    await this.prisma.orm.public.FileGenerationAsset.where({ id }).deleteAndCount();
  }

  async createEvent(data: {
    generationId: string;
    status: FileGenerationStatus;
    payloadJson?: InputJsonValue;
  }): Promise<void> {
    await this.prisma.orm.public.FileGenerationEvent.create(data);
  }

  async createAsset(data: FileGenerationAssetCreateInput): Promise<FileGenerationAssetRecord> {
    return this.prisma.orm.public.FileGenerationAsset.create(data);
  }

  async setAssetUrls(id: string, url: string): Promise<FileGenerationAssetRecord> {
    return this.prisma.orm.public.FileGenerationAsset.where({ id })
      .updateFirst({ url, downloadUrl: url })
      .then((row) => requireRow(row, 'FileGenerationAsset'));
  }

  async findAsset(
    generationId: string,
    assetId: string,
  ): Promise<FileGenerationAssetRecord | null> {
    return this.prisma.orm.public.FileGenerationAsset.where({ id: assetId, generationId }).first();
  }

  /** Assets whose time is up and whose bytes are still stored. */
  async findExpiredAssets(now: Date, take: number): Promise<FileGenerationAssetRecord[]> {
    return this.prisma.orm.public.FileGenerationAsset.where({ expiredAt: null })
      .where((asset) => asset.expiresAt.lte(now))
      .orderBy((asset) => asset.expiresAt.asc())
      .limit(take)
      .all();
  }

  async markAssetExpired(id: string, now: Date): Promise<void> {
    requireRow(
      await this.prisma.orm.public.FileGenerationAsset.where({ id }).updateFirst({
        expiredAt: now,
      }),
      'FileGenerationAsset',
    );
  }
}
