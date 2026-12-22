import { Inject, Injectable } from '@nestjs/common';
import {
  HIGHLIGHT_TIKTOK_CONSENT_VERSION,
  HighlightErrorCode,
  HighlightTiktokPrivacy,
} from '@claw/shared-types';

import { HighlightYoutubeAccountStatus } from '../../../../generated/prisma';
import { HIGHLIGHT_RIGHTS_PORT } from '../../contracts/constants/highlight-tokens.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { RightsPort } from '../../contracts/ports/highlight-rights.port';
import { isHighlightResultsExpired } from '../../contracts/utilities/highlight-result-retention.utility';
import { HighlightPublishSourceRepository } from '../../youtube/repositories/highlight-publish-source.repository';
import { HighlightYoutubeAccountRepository } from '../../youtube/repositories/highlight-youtube-account.repository';
import { HighlightSourceOwnershipService } from '../../youtube/services/highlight-source-ownership.service';
import type { HighlightPublishClipRow } from '../../youtube/types/highlight-publication.types';
import { highlightPublishableRendition } from '../../youtube/utilities/highlight-publication-build.utility';
import { isHighlightYoutubeSource } from '../../youtube/utilities/highlight-youtube-content.utility';
import type {
  HighlightCreateTiktokPostsBody,
  HighlightTiktokCreator,
  HighlightTiktokTarget,
} from '../types/highlight-tiktok.types';

/** Every check a new TikTok post passes before it is queued, TikTok's audit rules included. */
@Injectable()
export class HighlightTiktokAdmissionService {
  constructor(
    private readonly sources: HighlightPublishSourceRepository,
    private readonly ownership: HighlightSourceOwnershipService,
    private readonly youtubeAccounts: HighlightYoutubeAccountRepository,
    @Inject(HIGHLIGHT_RIGHTS_PORT) private readonly rights: RightsPort,
  ) {}

  /** What the request says by itself: the consent and the commercial content disclosure. */
  requireDeclarations(body: HighlightCreateTiktokPostsBody): void {
    if (body.consentVersion !== HIGHLIGHT_TIKTOK_CONSENT_VERSION) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_TIKTOK_CONSENT_REQUIRED);
    }
    const branded = body.yourBrand || body.brandedContent;
    const privateBranded =
      body.brandedContent && body.privacyLevel === HighlightTiktokPrivacy.SELF_ONLY;
    if (body.commercialDisclosure !== branded || privateBranded) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_TIKTOK_DISCLOSURE_INVALID);
    }
  }

  /** What TikTok says this account may do, and what an app that is not audited may do. */
  requireAllowed(
    body: HighlightCreateTiktokPostsBody,
    creator: HighlightTiktokCreator,
    audited: boolean,
  ): void {
    if (!creator.privacyOptions.includes(body.privacyLevel)) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_TIKTOK_PRIVACY_NOT_ALLOWED);
    }
    if (!audited && body.privacyLevel !== HighlightTiktokPrivacy.SELF_ONLY) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_TIKTOK_UNAUDITED_PRIVATE_ONLY);
    }
    if (
      (body.allowComment && creator.commentDisabled) ||
      (body.allowDuet && creator.duetDisabled) ||
      (body.allowStitch && creator.stitchDisabled)
    ) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_TIKTOK_INTERACTION_NOT_ALLOWED);
    }
  }

  /**
   * The requested clips of the caller's own job, in the request's order, each with the finished file
   * of the wanted shape. The job's results must still be readable and the rights confirmed; a
   * YouTube-link source only for someone whose connected YouTube channel owns the video.
   */
  async targets(
    userId: string,
    jobId: string,
    body: HighlightCreateTiktokPostsBody,
  ): Promise<HighlightTiktokTarget[]> {
    if (!(await this.sources.ownsJob(userId, jobId))) throw this.notFound();
    const clips = await this.sources.listJobClips(userId, jobId);
    const chosen = body.clips.map(({ clipId, title }) => {
      const clip = clips.find((candidate) => candidate.id === clipId);
      if (clip === undefined) throw this.notFound();
      return { clip, title };
    });
    const [first] = chosen;
    if (first !== undefined) await this.requireSource(userId, jobId, first.clip);
    const targets: HighlightTiktokTarget[] = [];
    for (const { clip, title } of chosen) {
      targets.push(await this.target(clip, title, body));
    }
    return targets;
  }

  private async requireSource(
    userId: string,
    jobId: string,
    clip: HighlightPublishClipRow,
  ): Promise<void> {
    if (isHighlightResultsExpired(clip.job, new Date())) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_RESULTS_EXPIRED);
    }
    if (!(await this.rights.hasAttestation(userId, jobId))) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_RIGHTS_REQUIRED);
    }
    if (!isHighlightYoutubeSource(clip.job)) return;
    for (const account of await this.youtubeAccounts.listVisible(userId)) {
      if (account.status !== HighlightYoutubeAccountStatus.ACTIVE) continue;
      if ((await this.ownership.refusal(jobId, clip.job, account)) === null) return;
    }
    throw new HighlightError(HighlightErrorCode.HIGHLIGHT_YOUTUBE_SOURCE_NOT_OWNED);
  }

  private async target(
    clip: HighlightPublishClipRow,
    title: string,
    body: HighlightCreateTiktokPostsBody,
  ): Promise<HighlightTiktokTarget> {
    const rendition = highlightPublishableRendition(clip, body.aspect);
    if (rendition === null) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_CLIP_NOT_READY);
    }
    const assetId = rendition.videoAssetId;
    const file = assetId === null ? null : await this.sources.findVideoFile(clip.jobId, assetId);
    if (assetId === null || file === null || file.totalBytes <= 0) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_ASSET_MISSING);
    }
    return {
      clipId: clip.id,
      renditionId: rendition.id,
      assetId,
      title,
      durationMs: clip.endMs - clip.startMs,
      relativePath: file.relativePath,
      bytes: file.totalBytes,
    };
  }

  private notFound(): HighlightError {
    return new HighlightError(HighlightErrorCode.HIGHLIGHT_NOT_FOUND);
  }
}
