import { Injectable, Logger, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { type ResearchJob, ResearchJobStatus } from '../../../generated/prisma';
import { canonicalUrlKey } from '../../research/utilities/fetch-targets.utility';
import { hostLaneKey } from '../../research/utilities/fetch-batch.utility';
import { researchSettingsRegistry } from '../../tunable-settings/settings/research.settings';
import { readResearchSetting } from '../../tunable-settings/utilities/research-tunables.utility';
import {
  DEEP_REUSE_MS_PER_HOUR,
  DEEP_REUSE_PROVIDER_KIND,
} from '../constants/deep-reuse.constants';
import { DEEP_JOB_RRF_K } from '../constants/deep-research.constants';
import { ResearchJobSourceRepository } from '../repositories/research-job-source.repository';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { ResearchPublicArtifactRepository } from '../repositories/research-public-artifact.repository';
import { deepReuseEntrySchema } from '../schemas/deep-reuse.schema';
import {
  mayShareResearch,
  reusableSourcesOf,
  reuseMatchKeyOf,
  reusePublicUrlOf,
} from '../utilities/deep-reuse.utility';
import type { DeepJobAcademicFound, DeepJobHit } from '../types/deep-research.types';

/**
 * Reuse of public research between jobs, off unless `research.deepReuse.enabled`. A completed eligible job leaves
 * the public addresses it opened; an equal later job gets them as extra links, which it opens and judges itself.
 * Neither side can learn who else asked. It never throws: reuse is never a reason for a job to fail.
 */
@Injectable()
export class DeepReuseService {
  private readonly logger = new Logger(DeepReuseService.name);

  constructor(
    private readonly artifacts: ResearchPublicArtifactRepository,
    private readonly jobs: ResearchJobRepository,
    private readonly sources: ResearchJobSourceRepository,
    @Optional() private readonly settings?: CachedSettingsReader,
  ) {}

  async publish(jobId: string): Promise<void> {
    if (!this.enabled()) {
      return;
    }
    try {
      const job = await this.jobs.findById(jobId);
      if (job?.status !== ResearchJobStatus.COMPLETED || !mayShareResearch(job)) {
        return;
      }
      const entries = reusableSourcesOf(await this.sources.forBundle(jobId));
      await this.artifacts.deleteOlderThan(this.oldestAllowed());
      if (entries.length > 0) {
        await this.artifacts.save(reuseMatchKeyOf(job), entries, job.finishedAt ?? new Date());
      }
    } catch (error) {
      this.logger.warn(`research.deep reuse not stored: ${describeErrorForLog(error)}`);
    }
  }

  async find(job: ResearchJob): Promise<DeepJobAcademicFound> {
    const none: DeepJobAcademicFound = { hits: [], providersUsed: [] };
    if (!this.enabled() || !mayShareResearch(job)) {
      return none;
    }
    try {
      const row = await this.artifacts.findFresh(reuseMatchKeyOf(job), this.oldestAllowed());
      const stored = Array.isArray(row?.sources) ? row.sources : [];
      const hits = stored.flatMap((value, position) => this.hitOf(job, value, position));
      return hits.length === 0 ? none : { hits, providersUsed: [DEEP_REUSE_PROVIDER_KIND] };
    } catch (error) {
      this.logger.warn(`research.deep reuse not read: ${describeErrorForLog(error)}`);
      return none;
    }
  }

  /** A stored row is checked again: the address rules of today decide, not the ones it was written under. */
  private hitOf(job: ResearchJob, value: unknown, position: number): DeepJobHit[] {
    const entry = deepReuseEntrySchema.safeParse(value);
    const url = entry.success ? reusePublicUrlOf(entry.data.url) : null;
    if (!entry.success || url === null) {
      return [];
    }
    return [
      {
        url,
        canonicalKey: canonicalUrlKey(url),
        host: hostLaneKey(url),
        title: null,
        snippet: '',
        query: job.topic,
        score: 1 / (DEEP_JOB_RRF_K + position + 1),
        providerKind: DEEP_REUSE_PROVIDER_KIND,
        publishedAt: entry.data.publishedAt === null ? null : new Date(entry.data.publishedAt),
        sourceType: entry.data.sourceType,
        language: entry.data.language,
        country: entry.data.country,
      },
    ];
  }

  private enabled(): boolean {
    return readResearchSetting(this.settings, researchSettingsRegistry.settings.deepReuseEnabled);
  }

  private oldestAllowed(): Date {
    const { deepReuseMaxAgeHours } = researchSettingsRegistry.settings;
    const hours = readResearchSetting(this.settings, deepReuseMaxAgeHours);
    return new Date(Date.now() - hours * DEEP_REUSE_MS_PER_HOUR);
  }
}
