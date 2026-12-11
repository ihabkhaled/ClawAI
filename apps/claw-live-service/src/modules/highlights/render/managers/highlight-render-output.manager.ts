import { HighlightErrorCode } from '@claw/shared-types';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';

import { HighlightAssetKind } from '../../../../generated/prisma';
import {
  HIGHLIGHT_CLIP_STORE_PORT,
  HIGHLIGHT_MEDIA_TOOL_PORT,
  HIGHLIGHT_MEDIA_WORKSPACE_PORT,
} from '../../contracts/constants/highlight-tokens.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { ClipStorePort } from '../../contracts/ports/highlight-clip-store.port';
import type { MediaToolPort } from '../../contracts/ports/highlight-media-tool.port';
import type { MediaWorkspacePort } from '../../contracts/ports/highlight-media-workspace.port';
import { HighlightRenderDirectoryAdapter } from '../adapters/highlight-render-directory.adapter';
import {
  HIGHLIGHT_THUMBNAIL_MAX_BYTES,
  HIGHLIGHT_THUMBNAIL_QUALITY_STEPS,
} from '../constants/highlight-ffmpeg.constants';
import {
  HIGHLIGHT_RENDER_ASS_FILE,
  HIGHLIGHT_RENDER_DURATION_TOLERANCE_MS,
  HIGHLIGHT_RENDER_FOCUS_FILE,
  HIGHLIGHT_RENDER_PROGRESS_ENCODE_SHARE,
  HIGHLIGHT_RENDER_PROGRESS_THUMBNAIL,
  HIGHLIGHT_RENDER_SRT_FILE,
  HIGHLIGHT_RENDER_THUMBNAIL_FILE,
  HIGHLIGHT_RENDER_VIDEO_FILE,
} from '../constants/highlight-render.constants';
import { HighlightRenderLayout } from '../enums/highlight-render-layout.enum';
import type { HighlightRenderPorts } from '../types/highlight-render-ports.types';
import type {
  HighlightProducedPaths,
  HighlightRenderDirectory,
  HighlightRenderedVideo,
  HighlightRenderFiles,
  HighlightRenderRequest,
  HighlightStoredRenderFile,
} from '../types/highlight-render.types';
import { highlightCropFocus } from '../utilities/highlight-crop-focus.utility';
import { HighlightFfmpegManager } from './highlight-ffmpeg.manager';

/**
 * Makes one rendition's files. ffmpeg writes `<name>.part-<generation>` inside a directory of this
 * rendition and lease generation; a part file is renamed only after ffprobe agrees with it.
 * Finished files go to the clip volume through the clip store, under names that carry the
 * generation too, so a stale worker can never overwrite a newer one's file. The directory is
 * removed whatever happens.
 */
@Injectable()
export class HighlightRenderOutputManager {
  private readonly logger = new Logger(HighlightRenderOutputManager.name);

  constructor(
    private readonly ffmpeg: HighlightFfmpegManager,
    private readonly directories: HighlightRenderDirectoryAdapter,
    @Optional()
    @Inject(HIGHLIGHT_MEDIA_WORKSPACE_PORT)
    private readonly workspace?: MediaWorkspacePort,
    @Optional() @Inject(HIGHLIGHT_MEDIA_TOOL_PORT) private readonly tools?: MediaToolPort,
    @Optional() @Inject(HIGHLIGHT_CLIP_STORE_PORT) private readonly store?: ClipStorePort,
  ) {}

  async produce(request: HighlightRenderRequest): Promise<HighlightRenderFiles> {
    const directory = await this.directories.create(
      await this.ports().workspace.jobDirectory(request.jobId),
      request.renditionId,
      request.generation,
    );
    try {
      const framed = await this.framed(directory, request);
      const video = await this.renderVideo(directory, framed);
      const thumbnail = await this.renderThumbnail(directory, framed);
      request.progress(HIGHLIGHT_RENDER_PROGRESS_THUMBNAIL);
      const captions =
        request.srtDocument === null
          ? null
          : await this.directories.writeText(
              directory,
              HIGHLIGHT_RENDER_SRT_FILE,
              request.srtDocument,
            );
      return await this.keep(request, { video, thumbnail, captions });
    } finally {
      await this.directories.remove(directory);
    }
  }

  /** A cropped render first looks where the action is; if that fails the crop stays centred. */
  private async framed(
    directory: HighlightRenderDirectory,
    request: HighlightRenderRequest,
  ): Promise<HighlightRenderRequest> {
    const { geometry, sourcePath, cut, threads, signal } = request;
    if (geometry.layout !== HighlightRenderLayout.CROP) return request;
    try {
      const outputPath = this.directories.partialPath(directory, HIGHLIGHT_RENDER_FOCUS_FILE);
      await this.ffmpeg.writeFocusFrames({ sourcePath, outputPath, cut, threads }, signal);
      const frames = await this.directories.readPartial(directory, HIGHLIGHT_RENDER_FOCUS_FILE);
      const outputAspect = geometry.width / geometry.height;
      const focus = highlightCropFocus(frames, geometry.sourceAspect ?? outputAspect, outputAspect);
      return { ...request, geometry: { ...geometry, focus } };
    } catch {
      signal.throwIfAborted();
      this.logger.warn(`the crop stays centred renditionId=${request.renditionId}`);
      return request;
    }
  }

  /** Removes stored files that will never be recorded. Never throws over the real error. */
  async discard(files: readonly (HighlightStoredRenderFile | null)[]): Promise<void> {
    for (const file of files) {
      if (file === null) continue;
      try {
        await this.ports().store.delete(file.relativePath);
      } catch {
        this.logger.warn('an unused render file was not removed');
      }
    }
  }

  /** Puts the finished files on the clip volume: all of them, or none. */
  private async keep(
    request: HighlightRenderRequest,
    paths: HighlightProducedPaths,
  ): Promise<HighlightRenderFiles> {
    const stored: HighlightStoredRenderFile[] = [];
    const put = async (
      kind: HighlightAssetKind,
      extension: string,
      sourcePath: string,
    ): Promise<HighlightStoredRenderFile> => {
      const file = await this.ports().store.put({
        jobId: request.jobId,
        kind,
        fileName: `${request.renditionId}-g${String(request.generation)}.${extension}`,
        sourcePath,
        signal: request.signal,
      });
      const kept = { ...file, bytes: Number(file.bytes) };
      stored.push(kept);
      return kept;
    };
    try {
      return {
        videoFile: await put(HighlightAssetKind.CLIP_VIDEO, 'mp4', paths.video.path),
        thumbnailFile:
          paths.thumbnail === null
            ? null
            : await put(HighlightAssetKind.THUMBNAIL, 'jpg', paths.thumbnail),
        captionsFile:
          paths.captions === null
            ? null
            : await put(HighlightAssetKind.CAPTIONS, 'srt', paths.captions),
        durationMs: paths.video.durationMs,
        loudnessNormalized: paths.video.loudnessNormalized,
      };
    } catch (error: unknown) {
      await this.discard(stored);
      throw error;
    }
  }

  private async renderVideo(
    directory: HighlightRenderDirectory,
    request: HighlightRenderRequest,
  ): Promise<HighlightRenderedVideo> {
    const { sourcePath, cut, threads, geometry, hasAudio, signal, assDocument } = request;
    const assPath =
      assDocument === null
        ? null
        : await this.directories.writeText(directory, HIGHLIGHT_RENDER_ASS_FILE, assDocument);
    const loudness = hasAudio
      ? await this.ffmpeg.measureLoudness({ sourcePath, cut, threads }, signal)
      : null;
    const outputPath = this.directories.partialPath(directory, HIGHLIGHT_RENDER_VIDEO_FILE);
    await this.ffmpeg.encodeVideo(
      { sourcePath, outputPath, cut, geometry, threads, hasAudio, loudness, assPath },
      signal,
      (fraction) => request.progress(fraction * HIGHLIGHT_RENDER_PROGRESS_ENCODE_SHARE),
    );
    const durationMs = await this.verifiedDuration(outputPath, request);
    const path = await this.directories.commit(directory, HIGHLIGHT_RENDER_VIDEO_FILE);
    return { path, durationMs, loudnessNormalized: loudness !== null };
  }

  /** ffprobe must agree before the file gets its final name: a cut-short file never ships. */
  private async verifiedDuration(path: string, request: HighlightRenderRequest): Promise<number> {
    const info = await this.ports().tools.probeFile(path, request.signal);
    const { width, height } = request.geometry;
    const sound =
      info.hasVideo &&
      info.hasAudio &&
      info.width === width &&
      info.height === height &&
      Math.abs(info.durationMs - request.cut.durationMs) <= HIGHLIGHT_RENDER_DURATION_TOLERANCE_MS;
    if (!sound) {
      this.logger.warn(
        `a rendered file did not verify renditionId=${request.renditionId} durationMs=${String(info.durationMs)} expectedMs=${String(request.cut.durationMs)}`,
      );
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_RENDER_FAILED);
    }
    return Math.round(info.durationMs);
  }

  /** A clip without a thumbnail is still a clip: a failure here only leaves it out. */
  private async renderThumbnail(
    directory: HighlightRenderDirectory,
    request: HighlightRenderRequest,
  ): Promise<string | null> {
    const outputPath = this.directories.partialPath(directory, HIGHLIGHT_RENDER_THUMBNAIL_FILE);
    const { sourcePath, cut, threads, geometry, signal } = request;
    try {
      for (const quality of HIGHLIGHT_THUMBNAIL_QUALITY_STEPS) {
        await this.ffmpeg.writeThumbnail(
          { sourcePath, outputPath, cut, geometry, threads, quality },
          signal,
        );
        const bytes = await this.directories.partialBytes(
          directory,
          HIGHLIGHT_RENDER_THUMBNAIL_FILE,
        );
        if (bytes > 0 && bytes <= HIGHLIGHT_THUMBNAIL_MAX_BYTES) {
          return await this.directories.commit(directory, HIGHLIGHT_RENDER_THUMBNAIL_FILE);
        }
      }
    } catch {
      signal.throwIfAborted();
    }
    this.logger.warn(`no thumbnail for renditionId=${request.renditionId}`);
    return null;
  }

  private ports(): HighlightRenderPorts {
    const { workspace, tools, store } = this;
    if (workspace === undefined || tools === undefined || store === undefined) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_RENDER_FAILED);
    }
    return { workspace, tools, store };
  }
}
