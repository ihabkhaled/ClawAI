import { Inject, Injectable } from '@nestjs/common';
import { HighlightErrorCode } from '@claw/shared-types';

import { HighlightYoutubeAccountStatus } from '../../../../generated/prisma';
import { HIGHLIGHT_RIGHTS_PORT } from '../../contracts/constants/highlight-tokens.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import { isHighlightResultsExpired } from '../../contracts/utilities/highlight-result-retention.utility';
import type { RightsPort } from '../../contracts/ports/highlight-rights.port';
import { HighlightSourceOwnershipService } from './highlight-source-ownership.service';
import { HighlightPublishSourceRepository } from '../repositories/highlight-publish-source.repository';
import { HighlightYoutubeAccountRepository } from '../repositories/highlight-youtube-account.repository';
import type { HighlightPublishSource } from '../types/highlight-publication.types';
import type { HighlightStoredAccount } from '../types/highlight-youtube-account.types';
import { isHighlightYoutubeSource } from '../utilities/highlight-youtube-content.utility';

/** The checks every new or repeated upload passes before it is queued. */
@Injectable()
export class HighlightPublicationAdmissionService {
  constructor(
    private readonly accounts: HighlightYoutubeAccountRepository,
    private readonly sources: HighlightPublishSourceRepository,
    private readonly ownership: HighlightSourceOwnershipService,
    @Inject(HIGHLIGHT_RIGHTS_PORT) private readonly rights: RightsPort,
  ) {}

  /** The caller's own channel, working. */
  async requireAccount(userId: string, accountId: string | null): Promise<HighlightStoredAccount> {
    const account = accountId === null ? null : await this.accounts.findOwned(userId, accountId);
    if (account === null) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_YOUTUBE_ACCOUNT_NOT_FOUND);
    }
    if (account.status !== HighlightYoutubeAccountStatus.ACTIVE) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_YOUTUBE_REAUTH_REQUIRED);
    }
    return account;
  }

  /**
   * Never an expired job (an upload is a download of its results, ADR-249), only with the user's
   * current rights attestation, and a YouTube-link source only to the channel that owns the video
   * (ADR-258; `accountId` is the channel the upload is for).
   */
  async requireSource(
    userId: string,
    jobId: string,
    source: HighlightPublishSource,
    accountId: string | null,
  ): Promise<void> {
    if (isHighlightResultsExpired(source, new Date())) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_RESULTS_EXPIRED);
    }
    if (!(await this.rights.hasAttestation(userId, jobId))) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_RIGHTS_REQUIRED);
    }
    if (!isHighlightYoutubeSource(source)) return;
    const account = await this.requireAccount(userId, accountId);
    const refusal = await this.ownership.refusal(jobId, source, account);
    if (refusal !== null) throw new HighlightError(refusal);
  }

  async requireVideoFile(jobId: string, assetId: string | null): Promise<void> {
    const file = assetId === null ? null : await this.sources.findVideoFile(jobId, assetId);
    if (file === null || file.totalBytes <= 0) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_ASSET_MISSING);
    }
  }
}
