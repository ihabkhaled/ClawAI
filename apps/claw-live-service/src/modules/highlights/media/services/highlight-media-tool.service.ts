import { join } from 'node:path';

import { HighlightErrorCode } from '@claw/shared-types';
import { Inject, Injectable } from '@nestjs/common';

import { HighlightProbeScope } from '../../contracts/enums/highlight-probe-scope.enum';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { MediaToolPort } from '../../contracts/ports/highlight-media-tool.port';
import type {
  HighlightAudioRequest,
  HighlightDownloadedFile,
  HighlightDownloadRequest,
  HighlightFrame,
  HighlightFrameRequest,
  HighlightMediaFileInfo,
  HighlightScanRequest,
  HighlightScanResult,
  HighlightSheetFile,
  HighlightSheetRequest,
} from '../../contracts/types/highlight-media.types';
import { HighlightMediaFilesAdapter } from '../adapters/highlight-media-files.adapter';
import {
  HIGHLIGHT_AUDIO_TIMEOUT_MS,
  HIGHLIGHT_DECODE_STALL_MS,
  HIGHLIGHT_FRAME_TIMEOUT_MS,
} from '../constants/highlight-ffmpeg.constants';
import { HIGHLIGHT_MEDIA_ROOT } from '../constants/highlight-media.constants';
import { HighlightDownloadManager } from '../managers/highlight-download.manager';
import { HighlightSheetManager } from '../managers/highlight-sheet.manager';
import {
  highlightAudioArgs,
  highlightFfprobeArgs,
  highlightFrameArgs,
  highlightScanArgs,
  highlightSheetArgs,
  highlightUploadFfprobeArgs,
} from '../utilities/highlight-ffmpeg-args.utility';
import { parseHighlightFfprobe } from '../utilities/highlight-ffprobe-parse.utility';
import {
  assertHighlightFrameRequest,
  assertHighlightLayout,
  assertHighlightRange,
  highlightCompletenessToleranceMs,
  highlightDecodeTimeoutMs,
} from '../utilities/highlight-media-check.utility';
import {
  highlightPartialPath,
  highlightPathInside,
} from '../utilities/highlight-media-path.utility';
import { createHighlightScanParser } from '../utilities/highlight-scan-parser.utility';
import { HighlightFfmpegRunnerService } from './highlight-ffmpeg-runner.service';

/**
 * The tools that touch hostile media. Every path in and out must lie inside the highlight volume;
 * every ffmpeg input is limited to local files and real containers; every output is written as
 * `<name>.part-<generation>` and renamed when complete.
 */
@Injectable()
export class HighlightMediaToolService implements MediaToolPort {
  constructor(
    @Inject(HIGHLIGHT_MEDIA_ROOT) private readonly root: string,
    private readonly files: HighlightMediaFilesAdapter,
    private readonly runner: HighlightFfmpegRunnerService,
    private readonly downloads: HighlightDownloadManager,
    private readonly sheets: HighlightSheetManager,
  ) {}

  async probeFile(
    path: string,
    signal: AbortSignal,
    scope: HighlightProbeScope = HighlightProbeScope.DOWNLOAD,
  ): Promise<HighlightMediaFileInfo> {
    const file = await this.inputFile(path);
    const args =
      scope === HighlightProbeScope.UPLOAD
        ? highlightUploadFfprobeArgs(file.path)
        : highlightFfprobeArgs(file.path);
    const output = await this.runner.probe(args, signal);
    return parseHighlightFfprobe(output, file.bytes);
  }

  async download(
    request: HighlightDownloadRequest,
    signal: AbortSignal,
    onProgress: (fraction: number) => void,
  ): Promise<HighlightDownloadedFile> {
    const targetDirectory = highlightPathInside(this.root, request.targetDirectory);
    const path = await this.downloads.download({ ...request, targetDirectory }, signal, onProgress);
    return { path, info: await this.probeFile(path, signal) };
  }

  async extractAudio(request: HighlightAudioRequest, signal: AbortSignal): Promise<void> {
    const { startMs, endMs } = request;
    if ((startMs === undefined) !== (endMs === undefined)) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_INVALID_STATE);
    }
    const range = startMs === undefined || endMs === undefined ? null : { startMs, endMs };
    if (range !== null) assertHighlightRange(range.startMs, range.endMs);
    const source = await this.inputFile(request.sourcePath);
    const threads = await this.runner.threads();
    await this.toFinalFile(request.outputPath, request.generation, (partial) =>
      this.runner.ffmpeg({
        args: highlightAudioArgs(source.path, partial, threads, range),
        signal,
        timeoutMs: HIGHLIGHT_AUDIO_TIMEOUT_MS,
      }),
    );
  }

  /** One frame per timestamp; a time past the end of the video has none and is left out. */
  async extractFrames(
    request: HighlightFrameRequest,
    signal: AbortSignal,
  ): Promise<HighlightFrame[]> {
    assertHighlightFrameRequest(request);
    const source = await this.inputFile(request.sourcePath);
    const directory = await this.outputDirectory(request.outputDirectory);
    const threads = await this.runner.threads();
    const frames: HighlightFrame[] = [];
    for (const atMs of request.timestampsMs) {
      const path = join(directory, `frame-${String(atMs)}.jpg`);
      const written = await this.toFinalFile(
        path,
        request.generation,
        (partial) =>
          this.runner.ffmpeg({
            args: highlightFrameArgs(source.path, partial, threads, atMs, request.width),
            signal,
            timeoutMs: HIGHLIGHT_FRAME_TIMEOUT_MS,
          }),
        true,
      );
      if (written) frames.push({ atMs, path });
    }
    return frames;
  }

  async scan(request: HighlightScanRequest, signal: AbortSignal): Promise<HighlightScanResult> {
    const { startMs, endMs, sheets } = request;
    assertHighlightRange(startMs, endMs);
    if (sheets !== undefined) assertHighlightLayout(sheets, endMs - startMs);
    const info = await this.probeFile(request.sourcePath, signal);
    if (!info.hasVideo) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_NO_VIDEO);
    const source = highlightPathInside(this.root, request.sourcePath);
    const directory = sheets === undefined ? null : await this.outputDirectory(sheets.directory);
    const threads = await this.runner.threads();
    const parser = createHighlightScanParser(endMs - startMs);
    const run = (outputPattern: string | null): Promise<void> =>
      this.runner.ffmpeg({
        args: highlightScanArgs({
          source,
          threads,
          startMs,
          endMs,
          hasAudio: info.hasAudio,
          sheets:
            sheets === undefined || outputPattern === null
              ? null
              : { layout: sheets, outputPattern },
        }),
        signal,
        timeoutMs: highlightDecodeTimeoutMs(endMs - startMs),
        stallTimeoutMs: HIGHLIGHT_DECODE_STALL_MS,
        onStderrLine: parser.push,
      });
    let files: HighlightSheetFile[] = [];
    if (sheets === undefined || directory === null) await run(null);
    else files = await this.sheets.write(directory, request.generation, sheets, request, run);
    this.assertComplete(parser.coveredMs(), Math.min(endMs, info.durationMs) - startMs);
    return { signals: parser.signals(Math.floor(startMs / 1000)), sheets: files };
  }

  async extractSheets(
    request: HighlightSheetRequest,
    signal: AbortSignal,
  ): Promise<HighlightSheetFile[]> {
    const { startMs, endMs } = request;
    assertHighlightRange(startMs, endMs);
    assertHighlightLayout(request, endMs - startMs);
    const source = await this.inputFile(request.sourcePath);
    const directory = await this.outputDirectory(request.outputDirectory);
    const threads = await this.runner.threads();
    return this.sheets.write(directory, request.generation, request, request, (outputPattern) =>
      this.runner.ffmpeg({
        args: highlightSheetArgs(source.path, outputPattern ?? '', threads, request, request),
        signal,
        timeoutMs: highlightDecodeTimeoutMs(endMs - startMs),
      }),
    );
  }

  /** A source that stops early was cut or is damaged: say so instead of scoring a hole. */
  private assertComplete(coveredMs: number, expectedMs: number): void {
    if (coveredMs < expectedMs - highlightCompletenessToleranceMs(expectedMs)) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_INCOMPLETE);
    }
  }

  private async inputFile(path: string): Promise<{ path: string; bytes: bigint }> {
    const inside = highlightPathInside(this.root, path);
    const bytes = await this.files.fileBytes(inside);
    if (bytes === null) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_ASSET_MISSING);
    return { path: inside, bytes };
  }

  private async outputDirectory(path: string): Promise<string> {
    // `%` would be read as a number pattern by ffmpeg's image writer.
    const inside = highlightPathInside(this.root, path);
    if (inside.includes('%') || !(await this.files.ensureDirectory(inside))) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_INVALID_STATE);
    }
    return inside;
  }

  /**
   * Runs a writer on the partial name and renames it on success. With `mayBeEmpty`, a run that
   * wrote nothing is false instead of a failure.
   */
  private async toFinalFile(
    finalPath: string,
    generation: number,
    write: (partial: string) => Promise<void>,
    mayBeEmpty = false,
  ): Promise<boolean> {
    const target = highlightPathInside(this.root, finalPath);
    const partial = highlightPartialPath(target, generation);
    await this.files.removeFile(partial);
    try {
      await write(partial);
      const bytes = await this.files.fileBytes(partial);
      if (bytes === null || bytes === 0n) {
        if (mayBeEmpty) return false;
        throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE);
      }
      await this.files.rename(partial, target);
      return true;
    } finally {
      await this.files.removeFile(partial);
    }
  }
}
