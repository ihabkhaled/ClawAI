import { Injectable } from '@nestjs/common';

import { HighlightRightsStage } from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { HighlightNewAttestation } from '../types/highlight-job-records.types';

/** Attestations are immutable: this repository only reads and inserts. */
@Injectable()
export class HighlightRightsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async has(userId: string, jobId: string, version: string): Promise<boolean> {
    const count = (
      await this.prisma.orm.public.HighlightRightsAttestation.where({
        userId,
        jobId,
        version,
      }).aggregate((agg) => ({ total: agg.count() }))
    ).total;
    return count > 0;
  }

  async record(userId: string, jobId: string, attestation: HighlightNewAttestation): Promise<void> {
    await this.prisma.orm.public.HighlightRightsAttestation.create({
      ...attestation,
      userId,
      jobId,
      stage: HighlightRightsStage.PUBLISH,
    });
  }
}
