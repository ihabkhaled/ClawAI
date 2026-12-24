import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Injectable, Logger } from '@nestjs/common';
import {
  MediaLinkFailureCode,
  type MediaLinkFetchRequest,
  type MediaLinkFetchResponse,
} from '@claw/shared-types';

import { sha256Hex } from '../../../common/utilities/hash.utility';
import type { HighlightIdentifiedSource } from '../../highlights/media/types/highlight-media-module.types';
import { ShareLinkService } from '../../sources/services/share-link.service';
import type { PlatformResolution } from '../../sources/types/platform.types';
import { logSafeUrl } from '../../sources/utilities/log-redaction.utility';
import {
  MEDIA_LINK_MAX_VIDEO_SECONDS,
  MEDIA_LINK_TEMP_PREFIX,
} from '../constants/media-link.constants';
import {
  MEDIA_LINK_FETCH_PROBE_TIMEOUT_MS,
  MEDIA_LINK_FETCH_TIMEOUT_MS,
  MEDIA_LINK_STORE_TIMEOUT_MS,
} from '../constants/media-link-timing.constants';
import { MediaLinkFileStoreClient } from '../clients/media-link-file-store.client';
import { MediaLinkKind } from '../enums/media-link-kind.enum';
import { MediaLinkError } from '../errors/media-link.error';
import { MediaLinkAssembleManager } from '../managers/media-link-assemble.manager';
import { MediaLinkDownloadManager } from '../managers/media-link-download.manager';
import { MediaLinkImageManager } from '../managers/media-link-image.manager';
import { MediaLinkProbeManager } from '../managers/media-link-probe.manager';
import type { MediaLinkDeadline, MediaLinkStoreRequest } from '../types/media-link.types';
import { mediaLinkCodeOf } from '../utilities/media-link-failure.utility';
import {
  identifyMediaLink,
  mediaLinkProvenance,
  toMediaLinkSource,
} from '../utilities/media-link-source.utility';
import { MediaLinkGateService } from './media-link-gate.service';
import { MediaLinkSlotsService } from './media-link-slots.service';

/**
 * `fetch`: one public video, or the picture of a post with no video (`durationSeconds` 0), probed, downloaded, scanned and stored as the user's own file. The
 * length is known and allowed BEFORE a byte is downloaded; the temp files never outlive the request.
 */
@Injectable()
export class MediaLinkFetchService {
  private readonly logger = new Logger(MediaLinkFetchService.name);

  constructor(
    private readonly gate: MediaLinkGateService,
    private readonly slots: MediaLinkSlotsService,
    private readonly shareLinks: ShareLinkService,
    private readonly probes: MediaLinkProbeManager,
    private readonly downloads: MediaLinkDownloadManager,
    private readonly assembler: MediaLinkAssembleManager,
    private readonly files: MediaLinkFileStoreClient,
    private readonly images: MediaLinkImageManager,
  ) {}

  async fetch(
    request: MediaLinkFetchRequest,
    caller: AbortSignal,
  ): Promise<MediaLinkFetchResponse> {
    try {
      const identified = identifyMediaLink(request.url);
      await this.gate.assertEnabled();
      const blockYoutube = await this.gate.assertDownloadAllowed(identified.url.href);
      return await this.slots.run(MediaLinkKind.FETCH, request.userId, () =>
        this.run({ ...identified, blockYoutube }, request, caller),
      );
    } catch (error: unknown) {
      const code = mediaLinkCodeOf(error);
      this.logger.log(`video ${logSafeUrl(request.url)} not fetched (${code})`);
      return { ok: false, code };
    }
  }

  private async run(
    identified: { url: URL; resolution: PlatformResolution; blockYoutube: boolean },
    request: MediaLinkFetchRequest,
    caller: AbortSignal,
  ): Promise<MediaLinkFetchResponse> {
    await this.gate.countOne(MediaLinkKind.FETCH, request.userId);
    const endsAt = Date.now() + MEDIA_LINK_FETCH_TIMEOUT_MS;
    const signal = AbortSignal.any([caller, AbortSignal.timeout(MEDIA_LINK_FETCH_TIMEOUT_MS)]);
    const followed = await this.shareLinks.follow(identified.resolution);
    const source = toMediaLinkSource(identified.url, followed);
    const maxSeconds = Math.min(request.maxDurationSeconds, MEDIA_LINK_MAX_VIDEO_SECONDS);
    const probe = await this.probes.probe(source, MEDIA_LINK_FETCH_PROBE_TIMEOUT_MS, signal);
    const { durationSeconds, title } = probe.facts;
    const { imageUrl, variant } = probe;
    if (imageUrl === null) this.assertLength(durationSeconds, maxSeconds);
    const directory = await mkdtemp(join(tmpdir(), MEDIA_LINK_TEMP_PREFIX));
    try {
      const media =
        imageUrl === null
          ? await this.assembler.assemble(
              await this.downloads.download({
                source,
                variant,
                directory,
                maxSeconds,
                signal,
                blockYoutube: identified.blockYoutube,
              }),
              directory,
              signal,
            )
          : await this.images.fetch(imageUrl, directory, signal);
      const fileId = await this.store(
        {
          userId: request.userId,
          filename: this.filename(source, imageUrl === null ? 'video' : 'image', media.extension),
          mimeType: media.mimeType,
          path: media.path,
          provenance: mediaLinkProvenance(source),
        },
        media.bytes,
        { signal, endsAt },
      );
      // 0 tells the caller the stored file is a picture.
      return { ok: true, fileId, durationSeconds: durationSeconds ?? 0, title };
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }

  /** An unknown length cannot be held to the plan's limit, so such a video is not downloaded. */
  private assertLength(durationSeconds: number | null, maxSeconds: number): void {
    if (durationSeconds === null) throw new MediaLinkError(MediaLinkFailureCode.UNAVAILABLE);
    // A limit of 0 asks for a picture only: no video is ever downloaded for it.
    if (durationSeconds > maxSeconds) throw new MediaLinkError(MediaLinkFailureCode.TOO_LONG);
  }

  /**
   * Counted against the day's bytes first. Not started unless storing can finish in time, and what
   * was stored for a caller who has since left is removed.
   */
  private async store(
    file: MediaLinkStoreRequest,
    bytes: number,
    deadline: MediaLinkDeadline,
  ): Promise<string> {
    await this.gate.countStoredBytes(file.userId, bytes);
    const left = deadline.endsAt - Date.now();
    if (deadline.signal.aborted || left < MEDIA_LINK_STORE_TIMEOUT_MS) {
      throw new MediaLinkError(MediaLinkFailureCode.TIMEOUT);
    }
    const fileId = await this.files.store(file);
    if (deadline.signal.aborted) {
      await this.files.remove(file.userId, fileId);
      throw new MediaLinkError(MediaLinkFailureCode.TIMEOUT);
    }
    return fileId;
  }

  /** Never the title: a stranger wrote it and file-service logs the name. */
  private filename(source: HighlightIdentifiedSource, kind: string, extension: string): string {
    const id = sha256Hex(source.watchUrl).slice(0, 8);
    return `${source.platform.toLowerCase()}-${kind}-${id}.${extension}`;
  }
}
