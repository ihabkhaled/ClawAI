import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { type LiveSessionCoverage } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';

/** LiveSessionCoverage: media-time intervals actually played with AI active. */
@Injectable()
export class LiveCoverageRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The session's current (most recent) interval on this run. */
  latest(sessionId: string, runId: string): Promise<LiveSessionCoverage | null> {
    return this.prisma.orm.public.LiveSessionCoverage.where({ sessionId, runId })
      .orderBy([(coverage) => coverage.createdAt.desc(), (coverage) => coverage.id.desc()])
      .first();
  }

  async extend(coverageId: string, toAt: bigint): Promise<void> {
    requireRow(
      await this.prisma.orm.public.LiveSessionCoverage.where({ id: coverageId }).updateFirst({
        toAt,
      }),
      'LiveSessionCoverage',
    );
  }

  async markGap(coverageId: string): Promise<void> {
    requireRow(
      await this.prisma.orm.public.LiveSessionCoverage.where({ id: coverageId }).updateFirst({
        endsInGap: true,
      }),
      'LiveSessionCoverage',
    );
  }

  async open(sessionId: string, runId: string, at: bigint): Promise<void> {
    await this.prisma.orm.public.LiveSessionCoverage.create({
      sessionId,
      runId,
      fromAt: at,
      toAt: at,
    });
  }
}
