import { HighlightErrorCode, HighlightMediaDisposition } from '@claw/shared-types';
import { contentDispositionHeader, ContentDispositionType } from '@claw/shared-utilities';
import { Inject, Injectable, Optional } from '@nestjs/common';

import { AppConfig } from '../../../../app/config/app.config';
import {
  HIGHLIGHT_CLIP_STORE_PORT,
  HIGHLIGHT_PULL_MEDIA_PORT,
} from '../../contracts/constants/highlight-tokens.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { ClipStorePort } from '../../contracts/ports/highlight-clip-store.port';
import type { HighlightPullMediaPort } from '../../contracts/ports/highlight-pull-media.port';
import { HIGHLIGHT_MEDIA_CONTENT_TYPES } from '../constants/highlight-delivery.constants';
import { HighlightRangeKind } from '../enums/highlight-range-kind.enum';
import { HighlightMediaRepository } from '../repositories/highlight-media.repository';
import type {
  HighlightMediaClaims,
  HighlightMediaRangeHeaders,
  HighlightMediaResponse,
  HighlightMediaTarget,
} from '../types/highlight-delivery.types';
import { highlightRenditionHolding } from '../utilities/highlight-media-asset.utility';
import { highlightMediaFileName } from '../utilities/highlight-media-name.utility';
import {
  highlightRangeToHonour,
  resolveHighlightRange,
} from '../utilities/highlight-media-range.utility';
import { verifyHighlightMediaToken } from '../utilities/highlight-media-token.utility';

/**
 * `GET /highlights/media/:token`. The token proves who asked and for which file; every request,
 * each range included, still checks the database, so deleting or expiring a clip ends its links at
 * once. No feature or plan gate. A token of another kind (TikTok's pull address) goes to its port.
 */
@Injectable()
export class HighlightMediaFileService {
  constructor(
    private readonly media: HighlightMediaRepository,
    @Inject(HIGHLIGHT_CLIP_STORE_PORT) private readonly store: ClipStorePort,
    @Optional()
    @Inject(HIGHLIGHT_PULL_MEDIA_PORT)
    private readonly pulls?: HighlightPullMediaPort,
  ) {}

  async open(token: string, headers: HighlightMediaRangeHeaders): Promise<HighlightMediaResponse> {
    const pulled = await this.pulls?.open(token, headers);
    if (pulled !== undefined && pulled !== null) return pulled;
    const now = new Date();
    const claims = verifyHighlightMediaToken(AppConfig.jwtSecret(), token, now.getTime());
    if (claims === null) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_MEDIA_TOKEN_INVALID);
    }
    const target = await this.target(claims, now);
    const totalBytes = Number(target.asset.bytes);
    const validators = {
      etag: `"${target.asset.sha256}"`,
      lastModified: target.asset.createdAt.toUTCString(),
    };
    const range = resolveHighlightRange(highlightRangeToHonour(headers, validators), totalBytes);
    if (range.kind === HighlightRangeKind.UNSATISFIABLE) return { stream: null, totalBytes };
    const wanted = range.kind === HighlightRangeKind.PARTIAL ? range : null;
    const file = await this.store.openRange(target.asset.relativePath, wanted);
    if (file.totalBytes !== totalBytes) {
      // Not the file that was recorded: never send it.
      file.stream.destroy();
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_ASSET_MISSING);
    }
    return {
      stream: file.stream,
      totalBytes,
      range: wanted === null ? null : { start: file.start, end: file.end },
      contentType: target.contentType,
      contentDisposition: this.disposition(claims.disposition, target),
      ...validators,
    };
  }

  /** The file the token names, if its owner may still have it. Everything else is not found. */
  private async target(claims: HighlightMediaClaims, now: Date): Promise<HighlightMediaTarget> {
    const clip = await this.media.findLiveClip(claims.userId, claims.clipId, now);
    if (clip === null) throw this.notFound();
    const rendition = highlightRenditionHolding(clip.renditions, claims.assetId);
    if (rendition === undefined) throw this.notFound();
    const asset = await this.media.findLiveAsset(clip.jobId, claims.assetId, now);
    if (asset === null) throw this.notFound();
    const contentType = new Map(Object.entries(HIGHLIGHT_MEDIA_CONTENT_TYPES)).get(asset.kind);
    if (contentType === undefined) throw this.notFound();
    return { clip, rendition, asset, contentType };
  }

  private disposition(
    disposition: HighlightMediaDisposition,
    target: HighlightMediaTarget,
  ): string {
    return contentDispositionHeader(
      disposition === HighlightMediaDisposition.ATTACHMENT
        ? ContentDispositionType.ATTACHMENT
        : ContentDispositionType.INLINE,
      highlightMediaFileName({
        title: target.clip.title,
        rank: target.clip.rank,
        aspect: target.rendition.aspect,
        kind: target.asset.kind,
      }),
    );
  }

  private notFound(): HighlightError {
    return new HighlightError(HighlightErrorCode.HIGHLIGHT_NOT_FOUND);
  }
}
