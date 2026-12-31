import { Injectable } from '@nestjs/common';
import { type DeepResearchEvidence } from '@claw/shared-types';

import { EntityNotFoundException } from '../../../common/errors/entity-not-found.exception';
import { ResearchJobStatus } from '../../../generated/prisma';
import { ResearchJobEvidenceRepository } from '../repositories/research-job-evidence.repository';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { planDocumentOf } from '../utilities/deep-plan-document.utility';
import { evidenceOf } from '../utilities/deep-evidence.utility';
import { fallbackReportOf } from '../utilities/deep-fallback-report.utility';
import { DeepPlannerLimitsService } from './deep-planner-limits.service';

/** The statuses a report can be written for: waiting for it, or ended without it (a late report is still taken). */
export const EVIDENCE_STATUSES: ReadonlySet<ResearchJobStatus> = new Set([
  ResearchJobStatus.WRITING,
  ResearchJobStatus.COMPLETED_PARTIAL,
  ResearchJobStatus.COMPLETED,
]);

/** What chat-service reads to write a report: the numbered sources with their notes. Another user's job is a 404. */
@Injectable()
export class DeepJobEvidenceService {
  constructor(
    private readonly jobs: ResearchJobRepository,
    private readonly evidence: ResearchJobEvidenceRepository,
    private readonly planner: DeepPlannerLimitsService,
  ) {}

  async of(jobId: string, userId: string): Promise<DeepResearchEvidence> {
    const job = await this.jobs.findOwned(jobId, userId);
    if (job?.deletedAt !== null || !EVIDENCE_STATUSES.has(job.status)) {
      throw new EntityNotFoundException('ResearchJob', jobId);
    }
    const sources = await this.evidence.sourcesForEvidence(job.id);
    const limits = this.planner.current();
    // The finished report travels with the evidence so a new chat about this job can show it.
    const report = job.reportMarkdown ?? fallbackReportOf(job, sources, limits.evidenceMaxSources);
    return {
      ...evidenceOf(job, sources, planDocumentOf(job.researchPlan), limits),
      ...(report ? { reportMarkdown: report } : {}),
    };
  }
}
