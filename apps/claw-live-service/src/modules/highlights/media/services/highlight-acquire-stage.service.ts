import { HighlightErrorCode, HighlightSourceKind, HighlightStage } from '@claw/shared-types';
import { dirname, join } from 'node:path';

import { Inject, Injectable, type OnModuleInit, Optional } from '@nestjs/common';

import { HighlightAssetKind } from '../../../../generated/prisma';
import { isYoutubeWatchUrl } from '../../../sources/utilities/server-pull-url.utility';
import { HIGHLIGHT_SINGLE_UNIT_KEY } from '../../contracts/constants/highlight-stage.constants';
import {
  HIGHLIGHT_SOURCE_LINK_PORT,
  HIGHLIGHT_SOURCE_SCAN_PORT,
  HIGHLIGHT_STAGE_REGISTRY,
} from '../../contracts/constants/highlight-tokens.constants';
import { HighlightProbeScope } from '../../contracts/enums/highlight-probe-scope.enum';
import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightSourceLinkPort } from '../../contracts/ports/highlight-source-link.port';
import type { HighlightSourceScanPort } from '../../contracts/ports/highlight-source-scan.port';
import type { HighlightStageRegistryPort } from '../../contracts/ports/highlight-stage-registry.port';
import type {
  HighlightAssetRef,
  HighlightMediaFileInfo,
} from '../../contracts/types/highlight-media.types';
import type {
  FencedTx,
  HighlightStageHandler,
  StageContext,
  UnitOutcome,
  UnitSpec,
  WorkUnit,
} from '../../contracts/types/highlight-stage.types';
import {
  HIGHLIGHT_SOURCE_FETCH_FALLBACK_CODES,
  HIGHLIGHT_SOURCE_FETCH_QUALITIES,
} from '../../source-fetch/constants/highlight-source-fetch.constants';
import { HighlightMediaFilesAdapter } from '../adapters/highlight-media-files.adapter';
import { HIGHLIGHT_MEDIA_ROOT } from '../constants/highlight-media.constants';
import {
  HIGHLIGHT_DOWNLOAD_MAX_TIMEOUT_MS,
  HIGHLIGHT_SOURCE_EXTENSIONS,
  HIGHLIGHT_SOURCE_FILE_STEM,
  HIGHLIGHT_UPLOAD_STAGING_NAME,
} from '../constants/highlight-ytdlp.constants';
import type { HighlightAcquiredSource, HighlightVendorTools } from '../types/highlight-fetch.types';
import { highlightAcquireResultSchema } from '../schemas/highlight-stage-result.schema';
import {
  highlightLinkSourceMaxBytes,
  highlightReservationBytes,
  highlightSourceBytesEstimate,
} from '../utilities/highlight-disk.utility';
import { isHighlightMeasuredDurationUrl } from '../utilities/highlight-duration.utility';
import { highlightSourceFileError } from '../utilities/highlight-media-check.utility';
import { highlightRelativePath } from '../utilities/highlight-media-path.utility';
import {
  highlightMediaFailure,
  highlightMediaOutcome,
} from '../utilities/highlight-stage-outcome.utility';
import { HighlightFetchDownloadManager } from '../managers/highlight-fetch-download.manager';
import { HighlightMediaToolService } from './highlight-media-tool.service';
import { HighlightMediaWorkspaceService } from './highlight-media-workspace.service';
import { HighlightUploadSourceService } from './highlight-upload-source.service';

/**
 * ACQUIRE: download the source once (up to 1080p), check what actually arrived (a video, complete,
 * within the limits) and record it as the SOURCE asset.
 *
 * A link's finished file is sniffed and scanned by ClamAV BEFORE ffprobe or ffmpeg read it (audit gap G3,
 * `HighlightSourceScanPort`): infected or not a video is deleted and failed; a scanner with no verdict retries the
 * unit (the file is kept and scanned again, not downloaded again) and never goes on unscanned; a build with no
 * scanner at all does the same. An uploaded file was scanned by its own check and a source an earlier run
 * recorded by this one: neither is scanned twice.
 */
@Injectable()
export class HighlightAcquireStageService implements HighlightStageHandler, OnModuleInit {
  readonly stage = HighlightStage.ACQUIRE;
  readonly optional = false;

  constructor(
    @Inject(HIGHLIGHT_MEDIA_ROOT) private readonly root: string,
    private readonly files: HighlightMediaFilesAdapter,
    private readonly tool: HighlightMediaToolService,
    private readonly workspace: HighlightMediaWorkspaceService,
    @Inject(HIGHLIGHT_STAGE_REGISTRY) private readonly registry: HighlightStageRegistryPort,
    @Optional() private readonly uploads?: HighlightUploadSourceService,
    @Optional()
    @Inject(HIGHLIGHT_SOURCE_SCAN_PORT)
    private readonly scanner?: HighlightSourceScanPort,
    @Optional() private readonly fetcher?: HighlightFetchDownloadManager,
    @Optional()
    @Inject(HIGHLIGHT_SOURCE_LINK_PORT)
    private readonly links?: HighlightSourceLinkPort,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  concurrency(): number {
    return 1;
  }

  isApplicable(): boolean {
    return true;
  }

  plan(): Promise<UnitSpec[]> {
    return Promise.resolve([{ unitKey: HIGHLIGHT_SINGLE_UNIT_KEY, phase: 0 }]);
  }

  async runUnit(
    ctx: StageContext,
    _unit: WorkUnit,
    signal: AbortSignal,
    progress: (fraction: number) => void,
  ): Promise<UnitOutcome> {
    try {
      return await this.acquire(ctx, signal, progress);
    } catch (error: unknown) {
      return highlightMediaOutcome(error);
    }
  }

  async persist(
    tx: FencedTx,
    ctx: StageContext,
    _unit: WorkUnit,
    outcome: UnitOutcome,
  ): Promise<void> {
    if (outcome.kind !== HighlightUnitOutcomeKind.DONE) return;
    const result = highlightAcquireResultSchema.parse(outcome.result);
    await this.workspace.registerAsset(tx, {
      jobId: ctx.job.id,
      kind: HighlightAssetKind.SOURCE,
      relativePath: result.relativePath,
      bytes: BigInt(result.bytes),
      sha256: result.sha256,
      producerStage: HighlightStage.ACQUIRE,
      expiresAt: null,
    });
  }

  private async acquire(
    ctx: StageContext,
    signal: AbortSignal,
    progress: (fraction: number) => void,
  ): Promise<UnitOutcome> {
    const source = await this.resolveSource(ctx, signal, progress);
    if (source === null) {
      return highlightMediaFailure(HighlightErrorCode.HIGHLIGHT_DISK_UNAVAILABLE);
    }
    const path = source.path;
    const info = await this.tool.probeFile(path, signal, this.probeScope(ctx));
    // ACQUIRE comes before every charge, so a wrong measured length costs the user nothing.
    const invalid = highlightSourceFileError(info, {
      expectedMs: ctx.job.durationMs,
      maxSeconds: ctx.plan.maxSourceSeconds,
      maxHeight: ctx.policy.maxSourceHeight,
      // A length measured by us, or a file the paid service fetched (ADR-302), is held to the length the job was priced
      // from: a vendor that returned a longer video cannot underprice it.
      measuredDuration:
        ctx.job.sourceKind !== HighlightSourceKind.UPLOAD &&
        (isHighlightMeasuredDurationUrl(ctx.job.watchUrl) || source.isFetched === true),
    });
    if (invalid !== null) {
      await this.files.removeFile(path);
      if (invalid === HighlightErrorCode.HIGHLIGHT_SOURCE_INCOMPLETE && source.isFetched === true) {
        // The retry asks the vendor one quality lower: the same ask answered the same broken file.
        await this.fetcher?.markIncomplete(dirname(path), this.pictureHeight(info));
      }
      return highlightMediaFailure(invalid);
    }
    const digest = await this.workspace.describeFile(path);
    if (!this.isTheScannedFile(digest.sha256, source.scannedSha256)) {
      // The file is not the one the scanner cleared (swapped after the scan): never recorded.
      await this.files.removeFile(path);
      return highlightMediaFailure(HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE);
    }
    return {
      kind: HighlightUnitOutcomeKind.DONE,
      result: {
        relativePath: highlightRelativePath(this.root, path),
        bytes: digest.bytes.toString(),
        sha256: digest.sha256,
        durationMs: info.durationMs,
        width: info.width,
        height: info.height,
        hasAudio: info.hasAudio,
      },
    };
  }

  /**
   * The source file: one an earlier run recorded and that is still whole (nothing scanned again), else a fetched one
   * (downloaded and scanned, or copied from an upload). Null when there is no disk to fetch it into.
   */
  private async resolveSource(
    ctx: StageContext,
    signal: AbortSignal,
    progress: (fraction: number) => void,
  ): Promise<HighlightAcquiredSource | null> {
    const kept = await this.existingSource(ctx.job.id);
    if (kept !== null) return { path: kept.path };
    if (!(await this.ensureReservation(ctx))) return null;
    return this.fetchSource(ctx, signal, progress);
  }

  /** An uploaded video is only MP4/MOV or Matroska/WebM: its probe loads no other parser. */
  private probeScope(ctx: StageContext): HighlightProbeScope {
    return ctx.job.sourceKind === HighlightSourceKind.UPLOAD
      ? HighlightProbeScope.UPLOAD
      : HighlightProbeScope.DOWNLOAD;
  }

  /** The smaller side, the way a quality is named (a portrait 720x1280 file is 720p). */
  private pictureHeight(info: HighlightMediaFileInfo): number {
    return Math.min(info.width ?? 0, info.height ?? 0);
  }

  /** True when no scan hash applies (an upload, a recorded source) or the file still has the hash that was scanned. */
  private isTheScannedFile(sha256: string, scanned: string | undefined): boolean {
    return scanned === undefined || sha256 === scanned;
  }

  /**
   * A link is downloaded and then scanned; a video file the user uploaded is verified again and copied (its own
   * check scanned it).
   */
  private async fetchSource(
    ctx: StageContext,
    signal: AbortSignal,
    progress: (fraction: number) => void,
  ): Promise<HighlightAcquiredSource> {
    if (ctx.job.sourceKind === HighlightSourceKind.UPLOAD) {
      return { path: await this.copyUpload(ctx, signal, progress) };
    }
    const path = await this.download(ctx, signal, progress);
    const isFetched = (await this.fetcher?.isFetched(dirname(path))) ?? false;
    return { path, scannedSha256: await this.scanDownload(path, ctx, signal), isFetched };
  }

  /**
   * The sniff and ClamAV scan of what yt-dlp produced, before the first ffprobe. Whatever is not a clean video is
   * deleted. Only a scanner that gave no verdict (or an abort) keeps the file: the retry scans it, it does not
   * download it again.
   */
  private async scanDownload(
    path: string,
    ctx: StageContext,
    signal: AbortSignal,
  ): Promise<string> {
    try {
      if (this.scanner === undefined) {
        throw new HighlightError(HighlightErrorCode.HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE);
      }
      const scanned = await this.scanner.scanDownloaded(
        path,
        { maxBytes: BigInt(ctx.policy.maxSourceBytes) },
        signal,
      );
      return scanned.sha256;
    } catch (error: unknown) {
      const kept =
        !(error instanceof HighlightError) ||
        error.code === HighlightErrorCode.HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE;
      if (!kept) await this.files.removeFile(path);
      throw error;
    }
  }

  /**
   * ADR-254: no download tool and no network. The uploaded file is probed again (the same checks as
   * a download), copied into the job's work folder while its sha256 is computed, and must match the
   * identity the API signed; a file that changed since is refused. The upload's own copy is the
   * API's: its sweeper removes it once this job holds the SOURCE asset.
   */
  private async copyUpload(
    ctx: StageContext,
    signal: AbortSignal,
    progress: (fraction: number) => void,
  ): Promise<string> {
    const uploadId = ctx.job.sourceUploadId;
    if (this.uploads === undefined || uploadId === undefined || uploadId === null) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED);
    }
    await this.uploads.sourcePath(uploadId);
    await this.workspace.jobDirectory(ctx.job.id);
    // Copy and verify FIRST (the API container writes the upload, so no tool may open it): the copy is hashed while it
    // is written and must equal the identity the API signed. Only that verified copy is probed.
    const stagingPath = this.workspace.workFilePath(ctx.job.id, HIGHLIGHT_UPLOAD_STAGING_NAME);
    const digest = await this.uploads.copyInto({
      uploadId,
      finalPath: stagingPath,
      generation: ctx.lease.generation,
      maxBytes: BigInt(ctx.policy.maxSourceBytes),
      signal,
      progress,
    });
    if (digest.sha256 !== ctx.job.sourceIdentity) {
      await this.files.removeFile(stagingPath);
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE);
    }
    let first: HighlightMediaFileInfo;
    try {
      first = await this.tool.probeFile(stagingPath, signal, HighlightProbeScope.UPLOAD);
    } catch (error: unknown) {
      if (!signal.aborted) await this.files.removeFile(stagingPath);
      throw error;
    }
    const invalid = highlightSourceFileError(first, {
      expectedMs: ctx.job.durationMs,
      maxSeconds: ctx.plan.maxSourceSeconds,
      maxHeight: ctx.policy.maxSourceHeight,
    });
    if (invalid !== null) {
      await this.files.removeFile(stagingPath);
      throw new HighlightError(invalid);
    }
    const finalPath = this.workspace.workFilePath(
      ctx.job.id,
      this.uploads.workName(first.formatName),
    );
    await this.files.rename(stagingPath, finalPath);
    return finalPath;
  }

  private async download(
    ctx: StageContext,
    signal: AbortSignal,
    progress: (fraction: number) => void,
  ): Promise<string> {
    const directory = await this.workspace.jobDirectory(ctx.job.id);
    // Only when no SOURCE row exists: a stale row means the file was found changed or gone, so it is fetched again.
    const hasRow = (await this.workspace.findAsset(ctx.job.id, HighlightAssetKind.SOURCE)) !== null;
    const finished = hasRow ? null : await this.finishedDownload(directory);
    if (finished !== null) return finished;
    // The file about to be written is not a vendor's until it is.
    await this.fetcher?.clearMark(directory);
    // A job already past PREFLIGHT stops here too, with no download (ADR-272).
    await this.workspace.requireDownloadAllowed(ctx.job.watchUrl);
    const file = await this.downloadWithinScanLimit(ctx, directory, signal, progress);
    return file.path;
  }

  /**
   * The download, capped at what the scanner can take. When it overflows that cap while the policy allows more, the
   * limit is OURS: the scan-limit code, which never costs the user a monthly job (owner decision 2026-12-03). Under a
   * policy that is itself the smaller cap, too large stays the user's own.
   */
  private async downloadWithinScanLimit(
    ctx: StageContext,
    directory: string,
    signal: AbortSignal,
    progress: (fraction: number) => void,
  ): Promise<{ path: string }> {
    try {
      return await this.downloadFile(ctx, directory, signal, progress);
    } catch (error: unknown) {
      const cap = highlightLinkSourceMaxBytes(ctx.policy.maxSourceBytes);
      if (
        error instanceof HighlightError &&
        error.code === HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE &&
        BigInt(ctx.policy.maxSourceBytes) > cap
      ) {
        throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_SCAN_LIMIT);
      }
      throw error;
    }
  }

  private async downloadFile(
    ctx: StageContext,
    directory: string,
    signal: AbortSignal,
    progress: (fraction: number) => void,
  ): Promise<{ path: string }> {
    try {
      const file = await this.tool.download(
        {
          watchUrl: ctx.job.watchUrl,
          targetDirectory: directory,
          // Never more than the scanner can take: a bigger file would only be refused after it was downloaded.
          maxBytes: highlightLinkSourceMaxBytes(ctx.policy.maxSourceBytes),
          maxHeight: ctx.policy.maxSourceHeight,
          durationMs: ctx.job.durationMs,
          timeoutMs: HIGHLIGHT_DOWNLOAD_MAX_TIMEOUT_MS,
          generation: ctx.lease.generation,
        },
        signal,
        progress,
      );
      return { path: file.path };
    } catch (error: unknown) {
      // ADR-302: only after our own attempt was refused in a way the paid service may answer.
      const tools = this.vendorTools(error, ctx);
      if (tools === null) throw error;
      return { path: await this.downloadFromVendor(tools, ctx, directory, signal, progress) };
    }
  }

  /** The paid-fetch tools and the original refusal, when that refusal of a YouTube link may be answered by them. */
  private vendorTools(error: unknown, ctx: StageContext): HighlightVendorTools | null {
    const { fetcher, links } = this;
    const isFetchable =
      fetcher !== undefined &&
      links !== undefined &&
      error instanceof HighlightError &&
      HIGHLIGHT_SOURCE_FETCH_FALLBACK_CODES.has(error.code) &&
      isYoutubeWatchUrl(ctx.job.watchUrl);
    return isFetchable ? { fetcher, links, original: error } : null;
  }

  /**
   * Asks the API role for a temporary link and downloads it at once (it lives about five minutes), at the tallest
   * picture the policy allows (never above 1080). A file past the scan cap steps one quality down and asks again; any
   * other failure is asked once more. The API counts the attempts and answers "nothing" when they are used up (or the
   * feature is off): the stage then fails with the ORIGINAL refusal, exactly as it did before the fallback existed.
   * The file goes through the same scan, sniff and media check as any link download.
   */
  private async downloadFromVendor(
    tools: HighlightVendorTools,
    ctx: StageContext,
    directory: string,
    signal: AbortSignal,
    progress: (fraction: number) => void,
  ): Promise<string> {
    const { fetcher, links, original } = tools;
    let maxHeight = await this.firstVendorHeight(tools, ctx, directory);
    let isRepeated = false;
    for (let step = 0; step <= HIGHLIGHT_SOURCE_FETCH_QUALITIES.length; step += 1) {
      const link = await links.link(ctx.lease, maxHeight, signal);
      if (link === null) throw original;
      try {
        return await fetcher.download(
          {
            url: link.url,
            extension: link.extension,
            targetDirectory: directory,
            maxBytes: highlightLinkSourceMaxBytes(ctx.policy.maxSourceBytes),
            timeoutMs: HIGHLIGHT_DOWNLOAD_MAX_TIMEOUT_MS,
            generation: ctx.lease.generation,
          },
          signal,
          progress,
        );
      } catch (error: unknown) {
        if (!(error instanceof HighlightError) || signal.aborted) throw error;
        if (error.code === HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE) {
          // Below the picture the vendor just gave, not below the one asked for.
          const lower = HIGHLIGHT_SOURCE_FETCH_QUALITIES.find((quality) => quality < link.height);
          if (lower === undefined) throw error;
          maxHeight = lower;
        } else if (isRepeated) {
          throw original;
        } else {
          isRepeated = true;
        }
      }
    }
    throw original;
  }

  /**
   * The tallest picture the policy allows (never above 1080), or one quality below a vendor file of this job that
   * stopped early; at the bottom, the same quality once more.
   */
  private async firstVendorHeight(
    tools: HighlightVendorTools,
    ctx: StageContext,
    directory: string,
  ): Promise<number> {
    const tallest = Math.min(ctx.policy.maxSourceHeight, HIGHLIGHT_SOURCE_FETCH_QUALITIES[0] ?? 0);
    const broken = await tools.fetcher.lowestIncompleteHeight(directory);
    const lower =
      broken === null
        ? undefined
        : HIGHLIGHT_SOURCE_FETCH_QUALITIES.find((quality) => quality < broken);
    return Math.min(tallest, lower ?? tallest);
  }

  /**
   * A finished download an earlier try of this unit left (the scanner gave no verdict): scanned again, not
   * downloaded again. `source.<ext>` only exists once yt-dlp finished and its size was checked; anything else is
   * the next download's to replace.
   */
  private async finishedDownload(directory: string): Promise<string | null> {
    for (const extension of HIGHLIGHT_SOURCE_EXTENSIONS) {
      const path = join(directory, `${HIGHLIGHT_SOURCE_FILE_STEM}.${extension}`);
      const bytes = await this.files.fileBytes(path);
      if (bytes !== null && bytes > 0n) return path;
    }
    return null;
  }

  /** A source an earlier run recorded and that is still whole: it is not downloaded again. */
  private async existingSource(
    jobId: string,
  ): Promise<{ asset: HighlightAssetRef; path: string } | null> {
    const asset = await this.workspace.findAsset(jobId, HighlightAssetKind.SOURCE);
    if (asset === null) return null;
    try {
      return { asset, path: await this.workspace.openAsset(asset) };
    } catch (error: unknown) {
      if (error instanceof HighlightError) return null;
      throw error;
    }
  }

  /** PREFLIGHT reserved the space; a job that lost it (released, resumed) reserves again. */
  private async ensureReservation(ctx: StageContext): Promise<boolean> {
    if ((await this.workspace.reservedBytes(ctx.job.id)) > 0n) return true;
    const estimate = highlightSourceBytesEstimate(ctx.job.durationMs, null);
    const largest = BigInt(ctx.policy.maxSourceBytes);
    const planned = estimate < largest ? estimate : largest;
    return this.workspace.reserveDisk(
      ctx.job.id,
      highlightReservationBytes(planned, ctx.job.durationMs),
    );
  }
}
