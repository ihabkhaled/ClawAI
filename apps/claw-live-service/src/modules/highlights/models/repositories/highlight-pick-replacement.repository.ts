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
    const job = await this.prisma.orm.public.HighlightJob.where({ id: jobId })
      .select('userId', 'planSlug', 'policyVersion')
      .include('models', (models) =>
        models
          .select('position', 'provider', 'model', 'supportsVision')
          .orderBy((model) => model.position.asc()),
      )
      .first();
    return job === null ? null : { jobId, ...job, picks: job.models };
  }

  /** Every replacement of the job, oldest sequence first. */
  async listForJob(jobId: string): Promise<HighlightPickReplacementRecord[]> {
    const rows = await this.prisma.orm.public.HighlightPickReplacement.where({ jobId })
      .orderBy([
        (replacement) => replacement.position.asc(),
        (replacement) => replacement.sequence.asc(),
      ])
      .all();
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
    const created = await this.prisma.orm.public.HighlightPickReplacement.createAndCount([input], {
      onConflict: 'skip',
    });
    return created === 1;
  }
}
