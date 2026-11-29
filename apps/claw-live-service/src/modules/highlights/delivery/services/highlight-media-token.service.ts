import {
  HighlightErrorCode,
  type HighlightMediaTokenRequest,
  type HighlightMediaTokenResponse,
} from '@claw/shared-types';
import { Injectable } from '@nestjs/common';

import { AppConfig } from '../../../../app/config/app.config';
import { HIGHLIGHT_MEDIA_TOKEN_TTL_MS } from '../../contracts/constants/highlight-limits.constants';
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
 * clip. No feature or plan gate: people can always take the clips they have.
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
    // A foreign, removed or expired clip looks the same: it does not exist.
    if (clip === null) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_NOT_FOUND);
    // The newest ready version of the shape asked for comes first.
    const rendition = clip.renditions.find((candidate) => candidate.aspect === request.aspect);
    const assetId =
      rendition === undefined ? null : highlightRenditionAssetId(rendition, request.kind);
    const asset =
      assetId === null ? null : await this.media.findLiveAsset(clip.jobId, assetId, now);
    if (assetId === null || asset?.kind !== HIGHLIGHT_MEDIA_ASSET_KINDS[request.kind]) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_CLIP_NOT_READY);
    }
    const expiresAtMs = now.getTime() + HIGHLIGHT_MEDIA_TOKEN_TTL_MS;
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
}
