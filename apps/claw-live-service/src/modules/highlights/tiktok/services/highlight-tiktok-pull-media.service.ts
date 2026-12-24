import { HighlightErrorCode } from '@claw/shared-types';
import { contentDispositionHeader, ContentDispositionType } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { AppConfig } from '../../../../app/config/app.config';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightPullMediaPort } from '../../contracts/ports/highlight-pull-media.port';
import { HighlightRangeKind } from '../../delivery/enums/highlight-range-kind.enum';
import type {
  HighlightMediaRangeHeaders,
  HighlightMediaResponse,
} from '../../delivery/types/highlight-delivery.types';
import {
  highlightRangeToHonour,
  resolveHighlightRange,
} from '../../delivery/utilities/highlight-media-range.utility';
import { HighlightTiktokHoldAdapter } from '../adapters/highlight-tiktok-hold.adapter';
import {
  HIGHLIGHT_TIKTOK_PULL_PREFIX,
  HIGHLIGHT_TIKTOK_PULLABLE_STATUSES,
} from '../constants/highlight-tiktok.constants';
import { HighlightTiktokPostRepository } from '../repositories/highlight-tiktok-post.repository';
import type { HighlightTiktokPostRow } from '../types/highlight-tiktok.types';
import { verifyHighlightTiktokPullToken } from '../utilities/highlight-tiktok-pull-token.utility';

/**
 * The address TikTok downloads the held file from: signed for one post and one attempt, expiring,
 * and dead as soon as the post is finished. It goes through the media route, so the token is kept
 * out of the logs like a download token.
 */
@Injectable()
export class HighlightTiktokPullMediaService implements HighlightPullMediaPort {
  constructor(
    private readonly posts: HighlightTiktokPostRepository,
    private readonly holds: HighlightTiktokHoldAdapter,
  ) {}

  async open(
    token: string,
    headers: HighlightMediaRangeHeaders,
  ): Promise<HighlightMediaResponse | null> {
    if (!token.startsWith(`${HIGHLIGHT_TIKTOK_PULL_PREFIX}.`)) return null;
    const post = await this.post(token);
    const totalBytes = Number(post.heldBytes);
    const validators = {
      etag: `"${post.id}-${String(totalBytes)}"`,
      lastModified: post.createdAt.toUTCString(),
    };
    const range = resolveHighlightRange(highlightRangeToHonour(headers, validators), totalBytes);
    if (range.kind === HighlightRangeKind.UNSATISFIABLE) return { stream: null, totalBytes };
    const wanted = range.kind === HighlightRangeKind.PARTIAL ? range : null;
    const file = await this.holds.openRange(post.id, wanted);
    if (file.totalBytes !== totalBytes) {
      // Not the file that was held: never send it.
      file.stream.destroy();
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_ASSET_MISSING);
    }
    return {
      stream: file.stream,
      totalBytes,
      range: wanted === null ? null : { start: file.start, end: file.end },
      contentType: 'video/mp4',
      contentDisposition: contentDispositionHeader(ContentDispositionType.ATTACHMENT, 'clip.mp4'),
      ...validators,
    };
  }

  private async post(token: string): Promise<HighlightTiktokPostRow> {
    const claims = verifyHighlightTiktokPullToken(AppConfig.jwtSecret(), token, Date.now());
    if (claims === null) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_MEDIA_TOKEN_INVALID);
    }
    const post = await this.posts.findById(claims.postId);
    if (
      post?.releasedAt !== null ||
      post.attempts !== claims.attempt ||
      !HIGHLIGHT_TIKTOK_PULLABLE_STATUSES.includes(post.status)
    ) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_NOT_FOUND);
    }
    return post;
  }
}
