import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import {
  HighlightErrorCode,
  type HighlightJobDetail,
  type HighlightJobListResponse,
  HighlightJobStatus,
  type HighlightRefundView,
} from '@claw/shared-types';

import {
  HIGHLIGHT_POLICY_PORT,
  HIGHLIGHT_WALLET_CHARGE_PORT,
} from '../../contracts/constants/highlight-tokens.constants';
import { HIGHLIGHT_MS_PER_HOUR } from '../../contracts/constants/highlight-policy.constants';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import { highlightResultRetentionHours } from '../../contracts/utilities/highlight-result-retention.utility';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightWalletChargePort } from '../../contracts/ports/highlight-wallet-charge.port';
import type { HighlightWalletJob } from '../../contracts/types/highlight-wallet.types';
import type { JobViewPort } from '../../contracts/ports/highlight-job-view.port';
import { HighlightJobRepository } from '../repositories/highlight-job.repository';
import type {
  HighlightJobDetailRow,
  HighlightListPosition,
} from '../types/highlight-job-records.types';
import type { HighlightJobListQuery } from '../types/highlight-job-requests.types';
import {
  decodeHighlightCursor,
  encodeHighlightCursor,
} from '../utilities/highlight-cursor.utility';
import {
  toHighlightJobDetail,
  toHighlightJobSummary,
  toHighlightRefundView,
} from '../utilities/highlight-job-view.utility';
import { HighlightRightsService } from './highlight-rights.service';
import { HighlightYoutubeStatusService } from './highlight-youtube-status.service';

/** The owner's own jobs. Reads stay available when the feature is off. */
@Injectable()
export class HighlightJobViewService implements JobViewPort {
  private readonly logger = new Logger(HighlightJobViewService.name);

  constructor(
    private readonly jobs: HighlightJobRepository,
    private readonly rights: HighlightRightsService,
    private readonly youtube: HighlightYoutubeStatusService,
    @Optional()
    @Inject(HIGHLIGHT_WALLET_CHARGE_PORT)
    private readonly wallet?: HighlightWalletChargePort,
    @Optional()
    @Inject(HIGHLIGHT_POLICY_PORT)
    private readonly policy?: HighlightPolicyPort,
  ) {}

  async list(userId: string, query: HighlightJobListQuery): Promise<HighlightJobListResponse> {
    const rows = await this.jobs.listOwned(
      userId,
      this.position(query.cursor),
      query.limit + 1,
      query.scope,
      query.search,
    );
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    const [charges, refunds] = await Promise.all([
      this.walletCharges(userId, page),
      this.refunds(page),
    ]);
    const now = new Date();
    return {
      items: page.map((row) =>
        toHighlightJobSummary(row, charges.get(row.id) ?? null, now, refunds.get(row.id) ?? null),
      ),
      nextCursor: rows.length > query.limit && last ? encodeHighlightCursor(last) : null,
    };
  }

  /** A foreign, deleted or unknown id is the same 404. */
  async detail(userId: string, jobId: string): Promise<HighlightJobDetail> {
    const detail = await this.snapshot(userId, jobId);
    if (detail === null) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_NOT_FOUND);
    return detail;
  }

  async snapshot(userId: string, jobId: string): Promise<HighlightJobDetail | null> {
    const row = await this.jobs.findOwned(userId, jobId);
    if (row === null) return null;
    const [rightsAttested, youtubeUpload, charges, refunds] = await Promise.all([
      this.rights.hasAttestation(userId, jobId),
      this.youtube.availability(userId, row.platform, true),
      this.walletCharges(userId, [row]),
      this.refunds([row]),
    ]);
    const walletChargeMicroUsd = charges.get(row.id) ?? null;
    return toHighlightJobDetail(row, {
      rightsAttested,
      youtubeUpload,
      walletChargeMicroUsd,
      resultRetentionHours: await this.retentionHours(row),
      refund: refunds.get(row.id) ?? null,
    });
  }

  /** Only a failed job can have one. A row that cannot be read never fails a read of the job. */
  private async refunds(
    jobs: ReadonlyArray<{ id: string; status: string }>,
  ): Promise<ReadonlyMap<string, HighlightRefundView>> {
    const failed = jobs.filter((job) => job.status === HighlightJobStatus.FAILED);
    if (failed.length === 0) return new Map();
    try {
      const rows = await this.jobs.listRefunds(failed.map((job) => job.id));
      return new Map(rows.map((row) => [row.jobId, toHighlightRefundView(row)]));
    } catch {
      this.logger.warn('refunds could not be read');
      return new Map();
    }
  }

  /**
   * A finished job says what it was really given (a job that ended before ADR-249 keeps its
   * days); a running one, what its pinned policy version will give it.
   */
  private async retentionHours(job: HighlightJobDetailRow): Promise<number> {
    if (job.finishedAt !== null && job.clipsExpireAt !== null) {
      const kept = job.clipsExpireAt.getTime() - job.finishedAt.getTime();
      return Math.round(kept / HIGHLIGHT_MS_PER_HOUR);
    }
    try {
      const pinned = await this.policy?.byVersion(job.policyVersion);
      return highlightResultRetentionHours(pinned?.config ?? null);
    } catch {
      return highlightResultRetentionHours(null);
    }
  }

  /** A figure that cannot be read never fails a read of the job: the view says it is unknown. */
  private async walletCharges(
    userId: string,
    jobs: readonly HighlightWalletJob[],
  ): Promise<ReadonlyMap<string, number | null>> {
    try {
      return (await this.wallet?.chargesFor(userId, jobs)) ?? new Map<string, number | null>();
    } catch {
      this.logger.warn('wallet charges could not be read');
      return new Map<string, number | null>();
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
