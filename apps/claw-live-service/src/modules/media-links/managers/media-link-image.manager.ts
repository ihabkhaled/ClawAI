import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { Injectable } from '@nestjs/common';
import { MediaLinkFailureCode } from '@claw/shared-types';

import { pinnedGet, PinnedRequestError } from '../../../common/utilities/pinned-request.utility';
import { LiveMediaGuardService } from '../../file-scan/services/live-media-guard.service';
import { SHARE_REDIRECT_USER_AGENT } from '../../sources/constants/platforms.constants';
import { SourceUrlGuardService } from '../../sources/services/source-url-guard.service';
import {
  MEDIA_LINK_IMAGE_TIMEOUT_MS,
  MEDIA_LINK_MAX_IMAGE_BYTES,
  MEDIA_LINK_MAX_IMAGE_REDIRECTS,
} from '../constants/media-link.constants';
import { MediaLinkError } from '../errors/media-link.error';
import type { MediaLinkMedia } from '../types/media-link.types';
import { safeThumbnailUrl } from '../utilities/media-link-info.utility';
import { passMediaLinkScan } from '../utilities/media-link-scan.utility';

/**
 * The one picture of an image post. Its address came from a platform's reply, so it is fetched like
 * a stranger's: https and a public-looking name, every address of the host public, the connection
 * pinned to what was checked, each redirect checked the same way, bytes capped. Then sniffed and
 * scanned (rule 73) before it is written anywhere.
 */
@Injectable()
export class MediaLinkImageManager {
  constructor(
    private readonly urls: SourceUrlGuardService,
    private readonly guard: LiveMediaGuardService,
  ) {}

  async fetch(imageUrl: string, directory: string, signal: AbortSignal): Promise<MediaLinkMedia> {
    const bytes = await this.download(imageUrl, signal);
    const kind = await passMediaLinkScan(() => this.guard.assertImageBytes(bytes), signal);
    const path = join(directory, `image.${kind.extension}`);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- this run's own temp directory
    await writeFile(path, bytes);
    return { path, extension: kind.extension, mimeType: kind.mimeType, bytes: bytes.length };
  }

  private async download(imageUrl: string, signal: AbortSignal): Promise<Buffer> {
    let next: string | null = imageUrl;
    for (let hop = 0; hop <= MEDIA_LINK_MAX_IMAGE_REDIRECTS; hop += 1) {
      const target: string | null = safeThumbnailUrl(next ?? undefined);
      if (target === null || signal.aborted) break;
      const url = new URL(target);
      const addresses = await this.urls.assertSafe(url);
      try {
        const reply = await pinnedGet(url, addresses, {
          timeoutMs: MEDIA_LINK_IMAGE_TIMEOUT_MS,
          maxBytes: MEDIA_LINK_MAX_IMAGE_BYTES,
          headers: { 'user-agent': SHARE_REDIRECT_USER_AGENT },
        });
        return reply.body;
      } catch (error: unknown) {
        if (!(error instanceof PinnedRequestError)) throw error;
        if (error.code === 'TOO_LARGE') throw new MediaLinkError(MediaLinkFailureCode.TOO_LARGE);
        if (error.location === null) break;
        next = URL.canParse(error.location, url) ? new URL(error.location, url).href : null;
      }
    }
    throw new MediaLinkError(MediaLinkFailureCode.UNAVAILABLE);
  }
}
