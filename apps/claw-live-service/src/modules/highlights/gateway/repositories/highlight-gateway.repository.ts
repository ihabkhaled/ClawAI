import { and, not } from '@prisma/orm-postgres/orm-client';
import { withRelation } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import {
  HighlightChargeKind,
  HighlightSpendKind,
  HighlightStage,
  type HighlightTombstone,
  type HighlightWorkUnit,
} from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { HIGHLIGHT_ABSORBED_KEY_PREFIX } from '../../models/constants/highlight-absorbed.constants';
import type {
  HighlightGatewayJob,
  HighlightGatewayRendition,
} from '../types/highlight-gateway-record.types';

/** What the gateway reads to bind a call to a job. It writes nothing. */
@Injectable()
export class HighlightGatewayRepository {
  constructor(private readonly prisma: PrismaService) {}

  findJob(jobId: string): Promise<HighlightGatewayJob | null> {
    return this.prisma.orm.public.HighlightJob.where({ id: jobId }).include('models').first();
  }

  findTombstone(jobId: string): Promise<HighlightTombstone | null> {
    return this.prisma.orm.public.HighlightTombstone.where({ jobId }).first();
  }

  findWorkUnit(
    jobId: string,
    stage: HighlightStage,
    unitKey: string,
  ): Promise<HighlightWorkUnit | null> {
    return this.prisma.orm.public.HighlightWorkUnit.where({ jobId, stage, unitKey }).first();
  }

  async findRendition(renditionId: string): Promise<HighlightGatewayRendition | null> {
    const row = await this.prisma.orm.public.HighlightRendition.where({ id: renditionId })
      .include('clip', (clip) => clip.select('jobId'))
      .first();
    return row === null ? null : withRelation(row, 'clip');
  }

  async hasClip(jobId: string, clipId: string): Promise<boolean> {
    return (
      (
        await this.prisma.orm.public.HighlightClip.where({ id: clipId, jobId }).aggregate(
          (agg) => ({ total: agg.count() }),
        )
      ).total > 0
    );
  }

  /** The source range of one clip of this job, or null when the job has no such clip. */
  async findClipRange(
    jobId: string,
    clipId: string,
  ): Promise<{ startMs: number; endMs: number } | null> {
    return this.prisma.orm.public.HighlightClip.where({ id: clipId, jobId })
      .select('startMs', 'endMs')
      .first();
  }

  /** Renditions of the job already charged or being charged, the named key not counted. */
  async countOtherRenderCharges(jobId: string, exceptKey: string): Promise<number> {
    const [charged, open] = await Promise.all([
      this.prisma.orm.public.HighlightUsageCharge.where({ jobId, kind: HighlightChargeKind.RENDER })
        .where((charge) => charge.idempotencyKey.neq(exceptKey))
        .aggregate((agg) => ({ total: agg.count() }))
        .then(({ total }) => total),
      this.prisma.orm.public.HighlightSpendReservation.where({
        jobId,
        kind: HighlightSpendKind.FIXED,
        settledAt: null,
      })
        .where((reservation) =>
          and(
            reservation.reservationKey.neq(exceptKey),
            not(reservation.reservationKey.like('%:analysis:%')),
          ),
        )
        .aggregate((agg) => ({ total: agg.count() }))
        .then(({ total }) => total),
    ]);
    return charged + open;
  }

  /**
   * Platform model calls this job has been dialled for. Speech-to-text is counted apart, and so are
   * billed picks the platform paid for (ADR-250), which have their own limits.
   */
  countPlatformModelCalls(jobId: string): Promise<number> {
    return this.prisma.orm.public.HighlightProviderCost.where({ jobId })
      .where((cost) =>
        and(
          cost.stage.neq(HighlightStage.TRANSCRIBE),
          not(cost.idempotencyKey.like(`${HIGHLIGHT_ABSORBED_KEY_PREFIX}%`)),
        ),
      )
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }
}
