import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Injectable, Logger } from '@nestjs/common';
import type {
  MediaLinkDescribeItem,
  MediaLinkDescribeRequest,
  MediaLinkDescribeResponse,
} from '@claw/shared-types';

import type { PlatformResolution } from '../../sources/types/platform.types';
import { ShareLinkService } from '../../sources/services/share-link.service';
import { logSafeUrl } from '../../sources/utilities/log-redaction.utility';
import {
  MEDIA_LINK_NO_CAPTION_TEXT,
  MEDIA_LINK_TEMP_PREFIX,
} from '../constants/media-link.constants';
import {
  MEDIA_LINK_DESCRIBE_TIMEOUT_MS,
  MEDIA_LINK_PROBE_TIMEOUT_MS,
} from '../constants/media-link-timing.constants';
import { MediaLinkKind } from '../enums/media-link-kind.enum';
import { MediaLinkProbeManager } from '../managers/media-link-probe.manager';
import type { MediaLinkCaptions, MediaLinkProbe, MediaLinkRead } from '../types/media-link.types';
import {
  captionLanguageOf,
  pickMediaLinkCaptionTrack,
} from '../utilities/media-link-captions.utility';
import { mediaLinkCodeOf } from '../utilities/media-link-failure.utility';
import { identifyMediaLink, toMediaLinkSource } from '../utilities/media-link-source.utility';
import { MediaLinkGateService } from './media-link-gate.service';
import { MediaLinkSlotsService } from './media-link-slots.service';

/** `describe`: public metadata and captions of registry links. No media is downloaded. */
@Injectable()
export class MediaLinkDescribeService {
  private readonly logger = new Logger(MediaLinkDescribeService.name);

  constructor(
    private readonly gate: MediaLinkGateService,
    private readonly slots: MediaLinkSlotsService,
    private readonly shareLinks: ShareLinkService,
    private readonly probes: MediaLinkProbeManager,
  ) {}

  async describe(
    request: MediaLinkDescribeRequest,
    signal: AbortSignal,
  ): Promise<MediaLinkDescribeResponse> {
    // One deadline for the whole answer, slot waits included: chat gives up after 30 s.
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(MEDIA_LINK_DESCRIBE_TIMEOUT_MS)]);
    const items = await Promise.all(request.urls.map((url) => this.item(url, request, deadline)));
    return { items };
  }

  private async item(
    url: string,
    request: MediaLinkDescribeRequest,
    signal: AbortSignal,
  ): Promise<MediaLinkDescribeItem> {
    try {
      const identified = identifyMediaLink(url);
      await this.gate.assertEnabled();
      const read = await this.slots.run(MediaLinkKind.DESCRIBE, request.userId, () =>
        this.read(identified, request, signal),
      );
      return { url, ...read };
    } catch (error: unknown) {
      const code = mediaLinkCodeOf(error);
      this.logger.log(`link ${logSafeUrl(url)} not described (${code})`);
      return { url, ok: false, code };
    }
  }

  private async read(
    identified: { url: URL; resolution: PlatformResolution },
    request: MediaLinkDescribeRequest,
    signal: AbortSignal,
  ): Promise<MediaLinkRead> {
    await this.gate.countOne(MediaLinkKind.DESCRIBE, request.userId);
    const followed = await this.shareLinks.follow(identified.resolution);
    const source = toMediaLinkSource(identified.url, followed);
    const probe = await this.probes.probe(source, MEDIA_LINK_PROBE_TIMEOUT_MS, signal);
    const text = {
      platform: source.platform,
      canonicalUrl: source.watchUrl,
      ...probe.facts,
    };
    try {
      const captions = await this.captions(
        probe,
        source.watchUrl,
        request.preferredLanguages,
        signal,
      );
      return { ok: true, description: { ...text, ...captions } };
    } catch (error: unknown) {
      // Never `ok`: the text says nothing about whether there are captions. None of it came from them.
      const code = mediaLinkCodeOf(error);
      return { ok: false, code, description: { ...text, ...MEDIA_LINK_NO_CAPTION_TEXT } };
    }
  }

  private async captions(
    probe: MediaLinkProbe,
    watchUrl: string,
    preferred: readonly string[],
    signal: AbortSignal,
  ): Promise<MediaLinkCaptions> {
    const track =
      probe.facts.durationSeconds === null
        ? null
        : pickMediaLinkCaptionTrack(probe.info, preferred);
    if (track === null) return MEDIA_LINK_NO_CAPTION_TEXT;
    const directory = await mkdtemp(join(tmpdir(), MEDIA_LINK_TEMP_PREFIX));
    try {
      // Throws when the listed track could not be read: the item fails, so nothing is downloaded.
      const transcript = await this.probes.captions(probe, watchUrl, track, directory, signal);
      if (transcript.length === 0) return MEDIA_LINK_NO_CAPTION_TEXT;
      return {
        captionLanguage: captionLanguageOf(track.key),
        captionSource: track.source,
        transcript,
      };
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
}
