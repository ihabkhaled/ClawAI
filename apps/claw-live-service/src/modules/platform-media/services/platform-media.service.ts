import { rm } from 'node:fs/promises';

import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { type MediaLinkDescription, MediaLinkFailureCode } from '@claw/shared-types';
import { createScratchDirectory, sweepScratchDirectories } from '@claw/shared-utilities';

import { MediaLinkFileStoreClient } from '../../media-links/clients/media-link-file-store.client';
import { MediaLinkKind } from '../../media-links/enums/media-link-kind.enum';
import { MediaLinkError } from '../../media-links/errors/media-link.error';
import { MediaLinkAssembleManager } from '../../media-links/managers/media-link-assemble.manager';
import { MediaLinkDownloadManager } from '../../media-links/managers/media-link-download.manager';
import { MediaLinkProbeManager } from '../../media-links/managers/media-link-probe.manager';
import { MediaLinkQuotaRepository } from '../../media-links/repositories/media-link-quota.repository';
import { MediaLinkDescribeService } from '../../media-links/services/media-link-describe.service';
import { MediaLinkGateService } from '../../media-links/services/media-link-gate.service';
import type { MediaLinkProbe, MediaLinkProvenance } from '../../media-links/types/media-link.types';
import {
  identifyMediaLink,
  mediaLinkProvenance,
  toMediaLinkSource,
} from '../../media-links/utilities/media-link-source.utility';
import { ShareLinkService } from '../../sources/services/share-link.service';
import { logSafeUrl } from '../../sources/utilities/log-redaction.utility';
import { PlatformMediaFileStoreClient } from '../clients/platform-media-file-store.client';
import {
  PLATFORM_MEDIA_AUDIO_FORMAT_ARGS,
  PLATFORM_MEDIA_SETTINGS_READER,
  PLATFORM_MEDIA_STORED_MB_PER_DAY,
  PLATFORM_MEDIA_TEMP_PREFIX,
} from '../constants/platform-media.constants';
import { platformMediaSettings } from '../../tunable-settings/settings/platform-media.settings';
import { PlatformMediaFormat } from '../enums/platform-media-format.enum';
import { PlatformMediaRefusal } from '../enums/platform-media-refusal.enum';
import { PlatformMediaError } from '../errors/platform-media.error';
import { PlatformMediaConvertManager } from '../managers/platform-media-convert.manager';
import type {
  PlatformMediaDeliverRequest,
  PlatformMediaDeliverResponse,
  PlatformMediaJob,
  PlatformMediaLimits,
  PlatformMediaOutput,
  PlatformMediaSettingsReader,
} from '../types/platform-media.types';
import { platformMediaErrorOf } from '../utilities/platform-media-refusal.utility';
import { platformMediaMessage } from '../utilities/platform-media-translations';

/**
 * One public platform link handed back as MP3, M4A or MP4, with the link's public text for a
 * summary. Downloads through the chat link path (ADR-271: registry, egress guard, scan before
 * ffmpeg), converts, reopens the result, stores it as the user's file.
 */
@Injectable()
export class PlatformMediaService implements OnModuleInit {
  private readonly logger = new Logger(PlatformMediaService.name);
  private running = 0;

  constructor(
    @Inject(PLATFORM_MEDIA_SETTINGS_READER)
    private readonly settings: PlatformMediaSettingsReader,
    private readonly gate: MediaLinkGateService,
    private readonly quota: MediaLinkQuotaRepository,
    private readonly shareLinks: ShareLinkService,
    private readonly probes: MediaLinkProbeManager,
    private readonly downloads: MediaLinkDownloadManager,
    private readonly assembler: MediaLinkAssembleManager,
    private readonly converter: PlatformMediaConvertManager,
    private readonly descriptions: MediaLinkDescribeService,
    private readonly files: MediaLinkFileStoreClient,
    /** Stores without the paid transcription a normal upload starts. */
    private readonly handBack: PlatformMediaFileStoreClient,
  ) {}

  /** A crash skips the cleanup of a job; the restarted process does it before it takes a new one. */
  async onModuleInit(): Promise<void> {
    const swept = await sweepScratchDirectories(PLATFORM_MEDIA_TEMP_PREFIX);
    if (swept > 0) {
      this.logger.warn(`onModuleInit: removed ${String(swept)} folder(s) a crash left behind`);
    }
  }

  async deliver(
    request: PlatformMediaDeliverRequest,
    caller: AbortSignal,
  ): Promise<PlatformMediaDeliverResponse> {
    try {
      this.assertOffered(request);
      // Off the registry is refused here, before any network request or quota count.
      const identified = identifyMediaLink(request.url);
      await this.gate.assertEnabled();
      const blockYoutube = await this.gate.assertDownloadAllowed(identified.url.href);
      return await this.inSlot(() => this.run(request, identified, blockYoutube, caller));
    } catch (error: unknown) {
      const { code, limit } = platformMediaErrorOf(
        error,
        this.limitsFor(request.format).maxSeconds,
      );
      this.logger.log(`platform media ${logSafeUrl(request.url)} refused (${code})`);
      const message = platformMediaMessage(code, request.language, limit);
      return { ok: false, code, limit, message };
    }
  }

  private assertOffered(request: PlatformMediaDeliverRequest): void {
    if (!this.settings.get(platformMediaSettings.settings.enabled)) {
      throw new PlatformMediaError(PlatformMediaRefusal.DISABLED);
    }
    const formatSwitch = {
      [PlatformMediaFormat.MP3]: platformMediaSettings.settings.mp3Enabled,
      [PlatformMediaFormat.M4A]: platformMediaSettings.settings.m4aEnabled,
      [PlatformMediaFormat.MP4]: platformMediaSettings.settings.mp4Enabled,
    }[request.format];
    if (!this.settings.get(formatSwitch)) {
      throw new PlatformMediaError(PlatformMediaRefusal.FORMAT_OFF);
    }
    if (!request.rightsConfirmed) {
      throw new PlatformMediaError(PlatformMediaRefusal.RIGHTS_NOT_CONFIRMED);
    }
  }

  /** Full means refused at once: nothing queues on the box that also serves live captions. */
  private async inSlot<T>(work: () => Promise<T>): Promise<T> {
    if (this.running >= this.settings.get(platformMediaSettings.settings.concurrency)) {
      throw new PlatformMediaError(PlatformMediaRefusal.BUSY);
    }
    this.running += 1;
    try {
      return await work();
    } finally {
      this.running -= 1;
    }
  }

  private async countOne(userId: string): Promise<void> {
    const day = new Date().toISOString().slice(0, 10);
    const total = await this.quota.count(MediaLinkKind.FETCH, userId, day);
    if (total === null) throw new PlatformMediaError(PlatformMediaRefusal.UNAVAILABLE);
    const cap = this.settings.get(platformMediaSettings.settings.perUserPerDay);
    if (total > cap) throw new PlatformMediaError(PlatformMediaRefusal.LIMIT_REACHED, cap);
  }

  private limitsFor(format: PlatformMediaFormat): PlatformMediaLimits {
    const video = format === PlatformMediaFormat.MP4;
    return {
      maxSeconds: this.settings.get(
        video
          ? platformMediaSettings.settings.maxVideoSeconds
          : platformMediaSettings.settings.maxAudioSeconds,
      ),
      maxBytes: this.settings.get(
        video
          ? platformMediaSettings.settings.maxVideoBytes
          : platformMediaSettings.settings.maxAudioBytes,
      ),
      maxHeight: this.settings.get(platformMediaSettings.settings.maxVideoHeight),
    };
  }

  private async run(
    request: PlatformMediaDeliverRequest,
    identified: ReturnType<typeof identifyMediaLink>,
    blockYoutube: boolean,
    caller: AbortSignal,
  ): Promise<PlatformMediaDeliverResponse> {
    await this.countOne(request.userId);
    const timeoutMs = this.settings.get(platformMediaSettings.settings.timeoutMs);
    const signal = AbortSignal.any([caller, AbortSignal.timeout(timeoutMs)]);
    const limits = this.limitsFor(request.format);
    const followed = await this.shareLinks.follow(identified.resolution);
    const source = toMediaLinkSource(identified.url, followed);
    const probe = await this.probes.probe(source, timeoutMs, signal);
    this.assertFetchable(probe, request.format, limits);
    const job: PlatformMediaJob = {
      source,
      variant: probe.variant,
      format: request.format,
      limits,
      blockYoutube,
      signal,
      provenance: mediaLinkProvenance(source),
    };
    const directory = await createScratchDirectory(PLATFORM_MEDIA_TEMP_PREFIX);
    try {
      const output = await this.produce(job, directory);
      // Before the store: once the file is the user's, nothing slow may stand between it and the answer.
      const summarySource = await this.summarySource(request, signal);
      const { platform, sourceHash } = job.provenance;
      const filename = `${platform.toLowerCase()}-${sourceHash.slice(0, 8)}.${request.format}`;
      const fileId = await this.store(request.userId, filename, output, job.provenance, caller);
      return {
        ok: true,
        fileId,
        format: request.format,
        durationSeconds: output.durationSeconds,
        bytes: output.bytes,
        provenance: job.provenance,
        summarySource,
      };
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }

  /** Known before a byte is downloaded; an unknown length cannot be held to a limit. */
  private assertFetchable(
    probe: MediaLinkProbe,
    format: PlatformMediaFormat,
    limits: PlatformMediaLimits,
  ): void {
    if (probe.imageUrl !== null) {
      throw new PlatformMediaError(
        format === PlatformMediaFormat.MP4
          ? PlatformMediaRefusal.NO_VIDEO_TRACK
          : PlatformMediaRefusal.NO_AUDIO_TRACK,
      );
    }
    const { durationSeconds } = probe.facts;
    if (durationSeconds === null) throw new PlatformMediaError(PlatformMediaRefusal.UNAVAILABLE);
    if (durationSeconds > limits.maxSeconds) {
      throw new PlatformMediaError(PlatformMediaRefusal.TOO_LONG, limits.maxSeconds);
    }
  }

  private async produce(job: PlatformMediaJob, directory: string): Promise<PlatformMediaOutput> {
    const { source, format, limits, signal } = job;
    const downloaded = await this.downloads.download({
      source,
      variant:
        format === PlatformMediaFormat.MP4
          ? job.variant
          : [...job.variant, ...PLATFORM_MEDIA_AUDIO_FORMAT_ARGS],
      directory,
      maxSeconds: limits.maxSeconds,
      signal,
      blockYoutube: job.blockYoutube,
    });
    // Scans every file before ffmpeg opens it (rule 73).
    const media = await this.assembler.assemble(downloaded, directory, signal);
    return this.converter.convert({
      input: media.path,
      directory,
      format,
      limits,
      provenance: job.provenance,
      signal,
    });
  }

  /** file-service scans again before it keeps it. A file nobody waits for is removed. */
  private async store(
    userId: string,
    filename: string,
    output: PlatformMediaOutput,
    provenance: MediaLinkProvenance,
    caller: AbortSignal,
  ): Promise<string> {
    await this.countStored(userId, output.bytes);
    if (caller.aborted) throw new PlatformMediaError(PlatformMediaRefusal.TIMEOUT);
    const { mimeType, path } = output;
    const fileId = await this.handBack.store({ userId, filename, mimeType, path, provenance });
    if (caller.aborted) {
      await this.files.remove(userId, fileId);
      throw new PlatformMediaError(PlatformMediaRefusal.TIMEOUT);
    }
    return fileId;
  }

  private async countStored(userId: string, bytes: number): Promise<void> {
    try {
      await this.gate.countStoredBytes(userId, bytes);
    } catch (error: unknown) {
      const full =
        error instanceof MediaLinkError && error.code === MediaLinkFailureCode.LIMIT_REACHED;
      if (!full) throw error;
      throw new PlatformMediaError(
        PlatformMediaRefusal.STORAGE_LIMIT_REACHED,
        PLATFORM_MEDIA_STORED_MB_PER_DAY,
      );
    }
  }

  /** The user asked for the file: a summary text that cannot be read is null, never a failure. */
  private async summarySource(
    request: PlatformMediaDeliverRequest,
    signal: AbortSignal,
  ): Promise<MediaLinkDescription | null> {
    const language = (request.language.split('-')[0] ?? 'en').toLowerCase();
    const answer = await this.descriptions
      .describe(
        { userId: request.userId, urls: [request.url], preferredLanguages: [language] },
        signal,
      )
      .catch(() => null);
    return answer?.items[0]?.description ?? null;
  }
}
