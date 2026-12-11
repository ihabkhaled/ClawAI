import {
  HighlightErrorCode,
  HighlightMediaDisposition,
  type HighlightMediaTokenRequest,
  type HighlightMediaTokenResponse,
} from '@claw/shared-types';
import { Injectable } from '@nestjs/common';

import { AppConfig } from '../../../../app/config/app.config';
import {
  HIGHLIGHT_MEDIA_DOWNLOAD_TOKEN_TTL_MS,
  HIGHLIGHT_MEDIA_TOKEN_TTL_MS,
} from '../../contracts/constants/highlight-limits.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import {
  HIGHLIGHT_MEDIA_ASSET_KINDS,
  HIGHLIGHT_MEDIA_URL_PREFIX,
} from '../constants/highlight-delivery.constants';
import { HighlightMediaRepository } from '../repositories/highlight-media.repository';
import { highlightRenditionAssetId } from '../utilities/highlight-media-asset.utility';
import { signHighlightMediaToken } from '../utilities/highlight-media-token.utility';

/**
 * `POST /highlights/clips/:id/media-tokens`: a short-lived link to one file of the caller's own
 * clip. No feature or plan gate: people can take the clips they have, until the job's download time
 * ends (ADR-249). A link never outlives that moment.
 */
@Injectable()
export class HighlightMediaTokenService {
  constructor(private readonly media: HighlightMediaRepository) {}

  async issue(
    userId: string,
    clipId: string,
    request: HighlightMediaTokenRequest,
  ): Promise<HighlightMediaTokenResponse> {
    const now = new Date();
    const clip = await this.media.findLiveClip(userId, clipId, now);
    if (clip === null) throw await this.refusal(userId, clipId, now);
    // The newest ready version of the shape asked for comes first.
    const rendition = clip.renditions.find((candidate) => candidate.aspect === request.aspect);
    const assetId =
      rendition === undefined ? null : highlightRenditionAssetId(rendition, request.kind);
    const asset =
      assetId === null ? null : await this.media.findLiveAsset(clip.jobId, assetId, now);
    if (assetId === null || asset?.kind !== HIGHLIGHT_MEDIA_ASSET_KINDS[request.kind]) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_CLIP_NOT_READY);
    }
    const lifetimeMs =
      request.disposition === HighlightMediaDisposition.ATTACHMENT
        ? HIGHLIGHT_MEDIA_DOWNLOAD_TOKEN_TTL_MS
        : HIGHLIGHT_MEDIA_TOKEN_TTL_MS;
    const expiresAtMs = Math.min(
      now.getTime() + lifetimeMs,
      clip.availableUntil?.getTime() ?? Number.POSITIVE_INFINITY,
    );
    const token = signHighlightMediaToken(AppConfig.jwtSecret(), {
      userId,
      clipId: clip.id,
      assetId,
      disposition: request.disposition,
      expiresAtMs,
    });
    return {
      url: `${HIGHLIGHT_MEDIA_URL_PREFIX}${token}`,
      expiresAt: new Date(expiresAtMs).toISOString(),
    };
  }

  /**
   * The owner of an expired clip is told its time is over; a foreign or removed clip looks like one
   * that never existed.
   */
  private async refusal(userId: string, clipId: string, now: Date): Promise<HighlightError> {
    const expired = await this.media.isOwnedExpiredClip(userId, clipId, now);
    return new HighlightError(
      expired
        ? HighlightErrorCode.HIGHLIGHT_RESULTS_EXPIRED
        : HighlightErrorCode.HIGHLIGHT_NOT_FOUND,
    );
  }
}
