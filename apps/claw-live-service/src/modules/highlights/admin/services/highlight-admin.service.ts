import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import {
  type HighlightAdminJobListResponse,
  type HighlightAdminJobView,
  type HighlightAdminOverview,
  HighlightErrorCode,
} from '@claw/shared-types';

import { HighlightJobStatus } from '../../../../generated/prisma';
import {
  HIGHLIGHT_MEDIA_WORKSPACE_PORT,
  HIGHLIGHT_POLICY_PORT,
} from '../../contracts/constants/highlight-tokens.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { MediaWorkspacePort } from '../../contracts/ports/highlight-media-workspace.port';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import type { HighlightDiskUsage } from '../../contracts/types/highlight-media.types';
import type { HighlightListPosition } from '../../jobs/types/highlight-job-records.types';
import type { HighlightJobListQuery } from '../../jobs/types/highlight-job-requests.types';
import {
  decodeHighlightCursor,
  encodeHighlightCursor,
} from '../../jobs/utilities/highlight-cursor.utility';
import { HighlightAdminRepository } from '../repositories/highlight-admin.repository';
import {
  highlightAdminWindows,
  toHighlightAdminJobView,
} from '../utilities/highlight-admin-view.utility';

/** The administrator's view of the studio. Works with the feature off. */
@Injectable()
export class HighlightAdminService {
  private readonly logger = new Logger(HighlightAdminService.name);

  constructor(
    private readonly repository: HighlightAdminRepository,
    @Inject(HIGHLIGHT_POLICY_PORT) private readonly policy: HighlightPolicyPort,
    @Optional()
    @Inject(HIGHLIGHT_MEDIA_WORKSPACE_PORT)
    private readonly workspace?: MediaWorkspacePort,
  ) {}

  async overview(now: Date = new Date()): Promise<HighlightAdminOverview> {
    const active = await this.policy.active();
    const { storedBytes, providerCostTodayMicroUsd, freeProviderCostTodayMicroUsd, ...counts } =
      await this.repository.counts(highlightAdminWindows(now));
    const disk = await this.disk();
    const freeBytes = disk?.freeBytes ?? null;
    return {
      ...counts,
      featureEnabled: active.config.featureEnabled,
      killSwitch: active.config.killSwitch,
      policyVersion: active.version,
      diskUsedBytes: Number(disk?.usedBytes ?? storedBytes),
      diskBudgetBytes: active.config.diskBudgetBytes,
      freeDiskBytes: freeBytes === null ? null : Number(freeBytes),
      youtubeDailyInsertCap: active.config.youtubeDailyInsertCap,
      providerCostTodayMicroUsd: Number(providerCostTodayMicroUsd),
      freeProviderCostTodayMicroUsd: Number(freeProviderCostTodayMicroUsd),
    };
  }

  async jobs(query: HighlightJobListQuery): Promise<HighlightAdminJobListResponse> {
    const rows = await this.repository.listJobs(this.position(query.cursor), query.limit + 1);
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: page.map(toHighlightAdminJobView),
      nextCursor: rows.length > query.limit && last ? encodeHighlightCursor(last) : null,
    };
  }

  /** Asks the engine to stop one job. Repeating it on a stopping job changes nothing. */
  async stop(adminId: string, jobId: string): Promise<HighlightAdminJobView> {
    const stopped = await this.repository.requestStop(jobId, new Date());
    const job = await this.repository.findJob(jobId);
    if (job === null) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_NOT_FOUND);
    if (stopped) this.logger.log(`job ${jobId} stopped by admin ${adminId}`);
    else if (job.status !== HighlightJobStatus.CANCELLING) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_INVALID_STATE);
    }
    return toHighlightAdminJobView(job);
  }

  private async disk(): Promise<HighlightDiskUsage | null> {
    try {
      return (await this.workspace?.diskUsage()) ?? null;
    } catch {
      this.logger.warn('disk usage could not be measured');
      return null;
    }
  }

  private position(cursor: string | undefined): HighlightListPosition | null {
    if (cursor === undefined) return null;
    const position = decodeHighlightCursor(cursor);
    if (position === null) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SETTINGS_INVALID);
    }
    return position;
  }
}
