import { Injectable, Logger } from '@nestjs/common';

import { EntityNotFoundException } from '../../../common/errors/entity-not-found.exception';
import { ResearchRunRepository } from '../../research/repositories/research-run.repository';
import { ResearchSourceRepository } from '../../research/repositories/research-source.repository';
import { CITATION_MAX_SOURCE_ROWS } from '../constants/notes.constants';
import { checkCitations, evidenceTextsOf } from '../utilities/citation-check.utility';
import type { CitationCheckResult, CitationToCheck } from '../types/validation.types';

/**
 * Citation verification (plan B5): is each cited URL part of this user's run, and
 * is the quoted text really in what that source said? Read-only and owner-scoped:
 * another user's run is a 404. No network: the run's stored evidence only.
 */
@Injectable()
export class CitationVerificationService {
  private readonly logger = new Logger(CitationVerificationService.name);

  constructor(
    private readonly runs: ResearchRunRepository,
    private readonly sources: ResearchSourceRepository,
  ) {}

  async verify(
    userId: string,
    runId: string,
    citations: readonly CitationToCheck[],
  ): Promise<CitationCheckResult[]> {
    const run = await this.runs.findById(runId, userId);
    if (run === null) {
      throw new EntityNotFoundException('ResearchRun', runId);
    }
    const stored = await this.sources.findByRun(runId, userId, CITATION_MAX_SOURCE_ROWS);
    const results = checkCitations(citations, evidenceTextsOf(run.bundle, stored));
    this.logger.log(
      `research.citations.verified run=${runId} total=${String(results.length)} ` +
        `ok=${String(results.filter((result) => result.status.startsWith('VERIFIED')).length)}`,
    );
    return results;
  }
}
