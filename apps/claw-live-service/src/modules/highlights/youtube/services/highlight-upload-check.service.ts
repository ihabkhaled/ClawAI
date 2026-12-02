import { Inject, Injectable } from '@nestjs/common';
import { FeatureDenialReason, HighlightErrorCode } from '@claw/shared-types';

import {
  HighlightClipStatus,
  HighlightJobStatus,
  HighlightRenditionStatus,
} from '../../../../generated/prisma';
import { HIGHLIGHT_RIGHTS_PORT } from '../../contracts/constants/highlight-tokens.constants';
import type { RightsPort } from '../../contracts/ports/highlight-rights.port';
import { isHighlightResultsExpired } from '../../contracts/utilities/highlight-result-retention.utility';
import { HighlightAccessService } from '../../shared/services/highlight-access.service';
import type { HighlightUploadRow } from '../types/highlight-publication.types';
import type { HighlightUploadRun } from '../types/highlight-upload.types';
import {
  isHighlightYoutubeSource,
  isHighlightYoutubeText,
} from '../utilities/highlight-youtube-content.utility';
import { HighlightSourceOwnershipService } from './highlight-source-ownership.service';
import { HighlightUploadOutcomeService } from './highlight-upload-outcome.service';

/**
 * Everything checked again before any byte goes to YouTube: the job, the source, the channel, the
 * clip, the rights attestation, the text and the user's access (role permission and plan state; an
 * administrator needs neither). An unreadable answer waits; it never passes. (The feature, the kill
 * switch and the app are the gate: a closed platform waits too.)
 */
@Injectable()
export class HighlightUploadCheckService {
  constructor(
    private readonly outcomes: HighlightUploadOutcomeService,
    @Inject(HIGHLIGHT_RIGHTS_PORT) private readonly rights: RightsPort,
    private readonly access: HighlightAccessService,
    private readonly ownership: HighlightSourceOwnershipService,
  ) {}

  /** True when the upload may go on; otherwise the row has been settled. */
  async passes(run: HighlightUploadRun): Promise<boolean> {
    try {
      const refusal =
        this.rowRefusal(run.row) ??
        (await this.sourceRefusal(run.row)) ??
        (await this.userRefusal(run.row));
      if (refusal === null) return true;
      await this.outcomes.fail(run, refusal);
    } catch {
      await this.outcomes.later(run);
    }
    return false;
  }

  private rowRefusal(row: HighlightUploadRow): HighlightErrorCode | null {
    if (row.job.status === HighlightJobStatus.DELETING) {
      return HighlightErrorCode.HIGHLIGHT_CLIP_NOT_READY;
    }
    if (isHighlightResultsExpired(row.job, new Date())) {
      return HighlightErrorCode.HIGHLIGHT_RESULTS_EXPIRED;
    }
    if (row.account?.userId !== row.userId) {
      return HighlightErrorCode.HIGHLIGHT_YOUTUBE_ACCOUNT_NOT_FOUND;
    }
    const ready =
      row.rendition.status === HighlightRenditionStatus.READY &&
      row.rendition.clip.status === HighlightClipStatus.READY &&
      row.rendition.videoAssetId !== null;
    if (!ready) return HighlightErrorCode.HIGHLIGHT_CLIP_NOT_READY;
    return isHighlightYoutubeText(row) ? null : HighlightErrorCode.HIGHLIGHT_CLIP_TEXT_INVALID;
  }

  /**
   * A YouTube-link source goes only to the channel that owns the video (ADR-258). The proof is on
   * the job (`sourceChannelId`); a job without it is checked with YouTube now. A lookup that fails
   * throws: the upload waits, it never passes.
   */
  private async sourceRefusal(row: HighlightUploadRow): Promise<HighlightErrorCode | null> {
    if (!isHighlightYoutubeSource(row.job)) return null;
    if (row.account === null) return HighlightErrorCode.HIGHLIGHT_YOUTUBE_ACCOUNT_NOT_FOUND;
    return this.ownership.refusal(row.jobId, row.job, row.account);
  }

  private async userRefusal(row: HighlightUploadRow): Promise<HighlightErrorCode | null> {
    if (!(await this.rights.hasAttestation(row.userId, row.jobId))) {
      return HighlightErrorCode.HIGHLIGHT_RIGHTS_REQUIRED;
    }
    const active = await this.access.requireActivePolicy();
    const { decision } = await this.access.callerAccess(row.userId, active);
    if (decision.reason === FeatureDenialReason.PLATFORM_CLOSED) {
      // Switched off for everyone: the upload waits, it does not fail.
      throw new Error('the platform is closed');
    }
    return decision.allowed ? null : HighlightErrorCode.HIGHLIGHT_PLAN_NOT_ALLOWED;
  }
}
