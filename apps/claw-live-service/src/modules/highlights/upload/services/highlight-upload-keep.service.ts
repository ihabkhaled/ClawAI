import type { HighlightPolicyConfig } from '@claw/shared-types';
import { Inject, Injectable, Optional } from '@nestjs/common';

import { HIGHLIGHT_HOURS_PER_DAY } from '../../contracts/constants/highlight-policy.constants';
import { HIGHLIGHT_DEFAULT_FAILED_UPLOAD_RETENTION_HOURS } from '../../contracts/constants/highlight-retry.constants';
import { HIGHLIGHT_POLICY_PORT } from '../../contracts/constants/highlight-tokens.constants';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import type {
  HighlightKeptUploadPolicyFacts,
  HighlightPartialUploadPolicyFacts,
} from '../../contracts/types/highlight-upload.types';
import { HIGHLIGHT_UPLOAD_HOUR_MS } from '../constants/highlight-upload.constants';
import type { HighlightUploadJob } from '../types/highlight-upload.types';
import { highlightPartialUploadHours } from '../utilities/highlight-upload-rules.utility';

/**
 * How long the uploaded file of an unsuccessful job stays usable for a retry (ADR-270): the
 * policy's `failedUploadRetentionHours` (24 when absent), never past the job's own retention. An
 * unreadable policy means the default.
 */
@Injectable()
export class HighlightUploadKeepService {
  constructor(
    @Optional()
    @Inject(HIGHLIGHT_POLICY_PORT)
    private readonly policies?: HighlightPolicyPort,
  ) {}

  /** The end of the keep window; null for a job that keeps nothing. */
  async keptUntil(job: HighlightUploadJob): Promise<Date | null> {
    return !job.isRetryable || job.finishedAt === null
      ? null
      : new Date(job.finishedAt.getTime() + (await this.hours()) * HIGHLIGHT_UPLOAD_HOUR_MS);
  }

  /** True while no job holds the upload, or only an unsuccessful one inside its keep window. */
  async isFree(job: HighlightUploadJob | null, now: Date = new Date()): Promise<boolean> {
    if (job === null) return true;
    const until = await this.keptUntil(job);
    return until !== null && until > now;
  }

  /** Hours a partly received upload waits for the rest (`partialUploadRetentionHours`). */
  async partialHours(): Promise<number> {
    return highlightPartialUploadHours(
      (await this.activeConfig()) as HighlightPartialUploadPolicyFacts | null,
    );
  }

  private async hours(): Promise<number> {
    const config = await this.activeConfig();
    if (config === null) return HIGHLIGHT_DEFAULT_FAILED_UPLOAD_RETENTION_HOURS;
    const { failedUploadRetentionHours } = config as HighlightKeptUploadPolicyFacts;
    return Math.min(
      failedUploadRetentionHours ?? HIGHLIGHT_DEFAULT_FAILED_UPLOAD_RETENTION_HOURS,
      config.jobRetentionDays * HIGHLIGHT_HOURS_PER_DAY,
    );
  }

  private async activeConfig(): Promise<HighlightPolicyConfig | null> {
    try {
      return (await this.policies?.active())?.config ?? null;
    } catch {
      return null;
    }
  }
}
