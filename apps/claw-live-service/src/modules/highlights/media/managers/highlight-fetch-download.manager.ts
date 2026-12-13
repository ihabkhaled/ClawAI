import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { join } from 'node:path';

import { HighlightErrorCode } from '@claw/shared-types';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';

import { EgressProxyService } from '../../../sources/services/egress-proxy.service';
import { HIGHLIGHT_POLICY_PORT } from '../../contracts/constants/highlight-tokens.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import { HIGHLIGHT_PARTIAL_FILE_MARKER } from '../../contracts/constants/highlight-storage.constants';
import { HighlightFetchFileAdapter } from '../adapters/highlight-fetch-file.adapter';
import { HighlightMediaFilesAdapter } from '../adapters/highlight-media-files.adapter';
import {
  HIGHLIGHT_FETCH_INCOMPLETE_MARKER_PREFIX,
  HIGHLIGHT_FETCH_MARKER_NAME,
  HIGHLIGHT_FETCH_MAX_REDIRECTS,
  HIGHLIGHT_FETCH_PROGRESS_STEP,
  HIGHLIGHT_FETCH_REDIRECT_STATUSES,
  HIGHLIGHT_FETCH_WORK_FILE_STEM,
} from '../constants/highlight-fetch.constants';
import {
  HIGHLIGHT_DOWNLOAD_DIRECTORY_NAME,
  HIGHLIGHT_DOWNLOAD_PROGRESS_CEILING,
  HIGHLIGHT_SOURCE_EXTENSIONS,
  HIGHLIGHT_SOURCE_FILE_STEM,
} from '../constants/highlight-ytdlp.constants';
import type { HighlightFetchRequest, HighlightFetchResponse } from '../types/highlight-fetch.types';
import { highlightWireCap } from '../utilities/highlight-download.utility';
import { openHighlightFetch } from '../utilities/highlight-fetch-request.utility';
import {
  highlightFetchTarget,
  highlightRedirectHost,
} from '../utilities/highlight-fetch-url.utility';
import { highlightPartialPath } from '../utilities/highlight-media-path.utility';
import { HighlightDownloadWatchdogManager } from './highlight-download-watchdog.manager';

/**
 * Downloads the file a vendor link names (ADR-302), in the isolated worker, through the run's own egress guard.
 * https on 443 only, TLS verified, at most two redirects each judged like the first address (only the vendor's own
 * domain), a stated size above the cap refused before a byte is read, the bytes counted while they stream, the same
 * watchdog as a yt-dlp download (disk space, stall, size), an overall time limit and the caller's abort. The work
 * happens in `download.part-<generation>/`; a finished file is moved out to `source.<ext>` exactly like
 * `HighlightDownloadManager`'s, so a resumed run finds it unchanged. Nothing is scanned or parsed here: the stage
 * scans it next. The signed link is never logged.
 */
@Injectable()
export class HighlightFetchDownloadManager {
  private readonly logger = new Logger(HighlightFetchDownloadManager.name);

  constructor(
    private readonly files: HighlightMediaFilesAdapter,
    private readonly sink: HighlightFetchFileAdapter,
    private readonly egress: EgressProxyService,
    private readonly watchdog: HighlightDownloadWatchdogManager,
    @Optional()
    @Inject(HIGHLIGHT_POLICY_PORT)
    private readonly policy?: HighlightPolicyPort,
  ) {}

  /** The finished file's path. The caller has already checked `targetDirectory`. */
  async download(
    request: HighlightFetchRequest,
    signal: AbortSignal,
    onProgress: (fraction: number) => void,
  ): Promise<string> {
    const extension = request.extension.toLowerCase();
    const start = highlightFetchTarget(request.url);
    if (start === null || !HIGHLIGHT_SOURCE_EXTENSIONS.has(extension)) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED);
    }
    const working = highlightPartialPath(
      join(request.targetDirectory, HIGHLIGHT_DOWNLOAD_DIRECTORY_NAME),
      request.generation,
    );
    await this.removeWorkFolders(request.targetDirectory);
    // A marker never outlives the file it described.
    await this.files.removeFile(join(request.targetDirectory, HIGHLIGHT_FETCH_MARKER_NAME));
    if (!(await this.files.ensureDirectory(working))) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_DISK_UNAVAILABLE);
    }
    try {
      const file = await this.fetch(request, start, working, extension, signal, onProgress);
      return await this.keep(request, file, extension);
    } finally {
      await this.files.removeTree(working);
    }
  }

  /** True when `source.<ext>` in this folder was fetched through the vendor (it is held to the priced length). */
  async isFetched(targetDirectory: string): Promise<boolean> {
    return (
      (await this.files.fileBytes(join(targetDirectory, HIGHLIGHT_FETCH_MARKER_NAME))) !== null
    );
  }

  /** Forgets the marker: the next `source.<ext>` came from somewhere else. */
  async clearMark(targetDirectory: string): Promise<void> {
    await this.files.removeFile(join(targetDirectory, HIGHLIGHT_FETCH_MARKER_NAME));
  }

  /** Remembers that the vendor's file at this picture height stopped early. */
  async markIncomplete(targetDirectory: string, height: number): Promise<void> {
    if (!Number.isSafeInteger(height) || height <= 0) return;
    const path = join(
      targetDirectory,
      `${HIGHLIGHT_FETCH_INCOMPLETE_MARKER_PREFIX}${String(height)}`,
    );
    // The sink never opens a file that exists.
    if ((await this.files.fileBytes(path)) === null) await this.sink.createEmpty(path);
  }

  /** The lowest picture height whose vendor file stopped early in this job, or null. */
  async lowestIncompleteHeight(targetDirectory: string): Promise<number | null> {
    const heights = (await this.files.listNames(targetDirectory))
      .filter((name) => name.startsWith(HIGHLIGHT_FETCH_INCOMPLETE_MARKER_PREFIX))
      .map((name) => Number(name.slice(HIGHLIGHT_FETCH_INCOMPLETE_MARKER_PREFIX.length)))
      .filter((height) => Number.isSafeInteger(height) && height > 0);
    return heights.length === 0 ? null : Math.min(...heights);
  }

  /** One request behind its own guard, then the body into the work folder. */
  private async fetch(
    request: HighlightFetchRequest,
    start: URL,
    working: string,
    extension: string,
    signal: AbortSignal,
    onProgress: (fraction: number) => void,
  ): Promise<string> {
    const stop = new AbortController();
    const clock = new AbortController();
    const timer = setTimeout(
      () => clock.abort(new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_TIMEOUT)),
      request.timeoutMs,
    );
    const limited = AbortSignal.any([signal, stop.signal, clock.signal]);
    const proxy = await this.egress.openRun({
      maxDownstreamBytes: highlightWireCap(request.maxBytes),
      onOverflow: () =>
        stop.abort(new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE)),
    });
    const watch = await this.watchdog.start({
      directory: working,
      maxBytes: request.maxBytes,
      proxy,
      policy: this.policy,
      stop,
      onProgress,
    });
    let response: HighlightFetchResponse | null = null;
    try {
      response = await this.open(proxy.url, start, request.maxBytes, limited);
      return await this.write(response, working, extension, request.maxBytes, limited, onProgress);
    } catch (error: unknown) {
      throw this.failure(error, signal, limited, proxy.stats().overflowed);
    } finally {
      watch();
      clearTimeout(timer);
      response?.release();
      await proxy.close();
    }
  }

  /**
   * The response to read: the first 200, after at most two redirects. Every address, the first included, must be
   * https on 443 on the vendor's domain. A stated size above the cap ends it here, before a byte of the body is read.
   */
  private async open(
    proxyUrl: string,
    start: URL,
    maxBytes: bigint,
    signal: AbortSignal,
  ): Promise<HighlightFetchResponse> {
    let url: URL | null = start;
    for (let hop = 0; hop <= HIGHLIGHT_FETCH_MAX_REDIRECTS; hop += 1) {
      if (url === null) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED);
      const response = await openHighlightFetch(proxyUrl, url, signal);
      if (response === null) {
        this.logger.warn(`vendor link could not be opened host=${url.hostname}`);
        throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_FAILED);
      }
      if (response.status === 200) {
        if (response.contentLength !== null && response.contentLength > maxBytes) {
          response.release();
          throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE);
        }
        return response;
      }
      response.release();
      if (!HIGHLIGHT_FETCH_REDIRECT_STATUSES.has(response.status)) {
        this.logger.warn(`vendor link answered status=${String(response.status)}`);
        throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_FAILED);
      }
      // Judged again exactly like the first address: another host, http or another port ends the download.
      const next: URL | null =
        response.location === null ? null : highlightFetchTarget(response.location, url);
      if (next === null)
        this.logger.warn(
          `vendor link redirect refused to=${highlightRedirectHost(response.location, url)}`,
        );
      url = next;
    }
    this.logger.warn('vendor link redirected too many times');
    throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED);
  }

  /** Streams the body into a new file, counting; stops past the cap. Returns the file's path. */
  private async write(
    response: HighlightFetchResponse,
    working: string,
    extension: string,
    maxBytes: bigint,
    signal: AbortSignal,
    onProgress: (fraction: number) => void,
  ): Promise<string> {
    const path = join(working, `${HIGHLIGHT_FETCH_WORK_FILE_STEM}.${extension}`);
    let bytes = 0n;
    let reported = 0;
    const stated = response.contentLength;
    const counter = new Transform({
      transform(chunk: Buffer, _encoding, done): void {
        bytes += BigInt(chunk.length);
        if (bytes > maxBytes) {
          done(new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE));
          return;
        }
        if (stated !== null && stated > 0n) {
          const fraction = Math.min(
            Number(bytes) / Number(stated),
            HIGHLIGHT_DOWNLOAD_PROGRESS_CEILING,
          );
          if (fraction - reported >= HIGHLIGHT_FETCH_PROGRESS_STEP) {
            reported = fraction;
            onProgress(fraction);
          }
        }
        done(null, chunk);
      },
    });
    await pipeline(response.body, counter, await this.sink.openNew(path), { signal });
    // A body that ended short of what the server stated is a cut connection, never a finished file.
    if (bytes === 0n || (stated !== null && bytes !== stated)) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_FAILED);
    }
    return path;
  }

  /** The reason a fetch ended, in the codes the stage already understands. */
  private failure(
    error: unknown,
    signal: AbortSignal,
    limited: AbortSignal,
    hasOverflowed: boolean,
  ): Error {
    // The caller's own abort (the lease, a cancel) is the engine's to see.
    if (signal.aborted) {
      return signal.reason instanceof Error ? signal.reason : new Error('HIGHLIGHT_FETCH_ABORTED');
    }
    // The watchdog's or the clock's reason wins over the abort it caused.
    if (limited.aborted && limited.reason instanceof HighlightError) return limited.reason;
    if (hasOverflowed) return new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE);
    if (error instanceof HighlightError) return error;
    this.logger.warn('vendor link download failed');
    return new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_FAILED);
  }

  /** Checks the finished file and moves it to `source.<ext>`, then marks it as fetched through the vendor. */
  private async keep(
    request: HighlightFetchRequest,
    path: string,
    extension: string,
  ): Promise<string> {
    const bytes = await this.files.fileBytes(path);
    if (bytes === null || bytes === 0n) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_FAILED);
    }
    const target = join(request.targetDirectory, `${HIGHLIGHT_SOURCE_FILE_STEM}.${extension}`);
    await this.files.rename(path, target);
    await this.sink.createEmpty(join(request.targetDirectory, HIGHLIGHT_FETCH_MARKER_NAME));
    return target;
  }

  /** Folders an earlier run left: their half files are never resumed. */
  private async removeWorkFolders(directory: string): Promise<void> {
    const prefix = `${HIGHLIGHT_DOWNLOAD_DIRECTORY_NAME}${HIGHLIGHT_PARTIAL_FILE_MARKER}`;
    for (const name of await this.files.listNames(directory)) {
      if (name.startsWith(prefix)) await this.files.removeTree(join(directory, name));
    }
  }
}
