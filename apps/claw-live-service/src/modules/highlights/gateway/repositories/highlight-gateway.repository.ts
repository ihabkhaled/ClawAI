import { Injectable } from '@nestjs/common';

import {
  HighlightChargeKind,
  HighlightSpendKind,
  HighlightStage,
  type HighlightTombstone,
  type HighlightWorkUnit,
} from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type {
  HighlightGatewayJob,
  HighlightGatewayRendition,
} from '../types/highlight-gateway-record.types';

/** What the gateway reads to bind a call to a job. It writes nothing. */
@Injectable()
export class HighlightGatewayRepository {
  constructor(private readonly prisma: PrismaService) {}

  findJob(jobId: string): Promise<HighlightGatewayJob | null> {
    return this.prisma.highlightJob.findUnique({
      where: { id: jobId },
      include: { models: true },
    });
  }

  findTombstone(jobId: string): Promise<HighlightTombstone | null> {
    return this.prisma.highlightTombstone.findUnique({ where: { jobId } });
  }

  findWorkUnit(
    jobId: string,
    stage: HighlightStage,
    unitKey: string,
  ): Promise<HighlightWorkUnit | null> {
    return this.prisma.highlightWorkUnit.findUnique({
      where: { jobId_stage_unitKey: { jobId, stage, unitKey } },
    });
  }

  findRendition(renditionId: string): Promise<HighlightGatewayRendition | null> {
    return this.prisma.highlightRendition.findUnique({
      where: { id: renditionId },
      include: { clip: { select: { jobId: true } } },
    });
  }

  async hasClip(jobId: string, clipId: string): Promise<boolean> {
    return (await this.prisma.highlightClip.count({ where: { id: clipId, jobId } })) > 0;
  }

  /** Renditions of the job already charged or being charged, the named key not counted. */
  async countOtherRenderCharges(jobId: string, exceptKey: string): Promise<number> {
    const [charged, open] = await Promise.all([
      this.prisma.highlightUsageCharge.count({
        where: { jobId, kind: HighlightChargeKind.RENDER, idempotencyKey: { not: exceptKey } },
      }),
      this.prisma.highlightSpendReservation.count({
        where: {
          jobId,
          kind: HighlightSpendKind.FIXED,
          settledAt: null,
          reservationKey: { not: exceptKey },
          NOT: { reservationKey: { contains: ':analysis:' } },
        },
      }),
    ]);
    return charged + open;
  }

  /** Platform model calls this job has been dialled for (speech-to-text is counted apart). */
  countPlatformModelCalls(jobId: string): Promise<number> {
    return this.prisma.highlightProviderCost.count({
      where: { jobId, stage: { not: HighlightStage.TRANSCRIBE } },
    });
  }
}
