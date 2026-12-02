import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type {
  HighlightFallbackJobFacts,
  HighlightNewPickReplacement,
  HighlightPickReplacementRecord,
} from '../types/highlight-fallback.types';

/**
 * `highlight_pick_replacements` (ADR-255): the models that took over for a pick that could not
 * answer, and what the job's own picks and plan are. Only the API role reads and writes it.
 */
@Injectable()
export class HighlightPickReplacementRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The job's owner, plan, pinned policy and picks; null when the job is gone. */
  async jobFacts(jobId: string): Promise<HighlightFallbackJobFacts | null> {
    const job = await this.prisma.highlightJob.findUnique({
      where: { id: jobId },
      select: {
        userId: true,
        planSlug: true,
        policyVersion: true,
        models: {
          orderBy: { position: 'asc' },
          select: { position: true, provider: true, model: true, supportsVision: true },
        },
      },
    });
    return job === null ? null : { jobId, ...job, picks: job.models };
  }

  /** Every replacement of the job, oldest sequence first. */
  async listForJob(jobId: string): Promise<HighlightPickReplacementRecord[]> {
    const rows = await this.prisma.highlightPickReplacement.findMany({
      where: { jobId },
      orderBy: [{ position: 'asc' }, { sequence: 'asc' }],
    });
    return rows.map((row) => ({
      position: row.position,
      sequence: row.sequence,
      provider: row.provider,
      model: row.model,
      supportsVision: row.supportsVision,
      replacedProvider: row.replacedProvider,
      replacedModel: row.replacedModel,
      reasonCode: row.reasonCode,
      source: row.source,
    }));
  }

  /**
   * Writes one replacement. False when the pick already has that sequence or another pick of the
   * job already uses that model: the first writer stands, and the caller reads what stands.
   */
  async create(input: HighlightNewPickReplacement): Promise<boolean> {
    const created = await this.prisma.highlightPickReplacement.createMany({
      data: [input],
      skipDuplicates: true,
    });
    return created.count === 1;
  }
}
