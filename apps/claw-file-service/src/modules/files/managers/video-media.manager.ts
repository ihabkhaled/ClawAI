import { Injectable, Logger } from '@nestjs/common';
import { VideoProcessingFailureReason } from '@claw/shared-types';
import { MediaProcessStatus } from '../../../common/enums';
import { MediaSourceUnreadableError } from '../../../common/errors';
import { copyStoredFile } from '../../../common/utilities';
import {
  createMediaTempDir,
  mediaTempPath,
  readMediaTempFile,
  removeMediaTempDir,
  writeMediaTempFile,
} from '../../../common/utilities/media-process.utility';
import {
  detectAudioVolume,
  extractAudioTrack,
  extractVideoFrame,
  probeMediaFile,
} from '../adapters/media-tool.adapter';
import {
  MEDIA_TEMP_INPUT_NAME,
  VIDEO_AUDIO_TEMP_NAME,
  VIDEO_FRAME_TEMP_EXTENSION,
  VIDEO_FRAME_TEMP_PREFIX,
  VIDEO_THUMBNAIL_MAX_BYTES,
  VIDEO_THUMBNAIL_MAX_WIDTH,
  VIDEO_THUMBNAIL_POSITION_PERCENT,
  VIDEO_THUMBNAIL_TEMP_NAME,
} from '../constants/video-processing.constants';
import { MAX_TRANSCRIBABLE_AUDIO_BYTES } from '../constants/transcription.constants';
import {
  type MediaProcessResult,
  type MediaWorkspace,
  type StoredMediaSource,
  type VideoProbeOutcome,
} from '../types/video-processing.types';
import { parseProbeOutput } from '../utilities/video-probe.utility';
import { parseMaxVolumeDb } from '../utilities/volume-detect.utility';
import { FilesRepository } from '../repositories/files.repository';

/**
 * Everything ffmpeg does to a video, inside one per-job temp dir (batch 7).
 *
 * `withWorkspace` is the only way in: it makes a random `os.tmpdir()` dir,
 * copies the stored bytes to a FIXED name inside it (so the user's filename
 * never becomes an argument), runs the work, and removes the dir in `finally`
 * — on success, on failure and on a throw. Nothing this manager produces is
 * written anywhere else; the thumbnail and frames come back as buffers.
 */
@Injectable()
export class VideoMediaManager {
  private readonly logger = new Logger(VideoMediaManager.name);

  constructor(private readonly filesRepository: FilesRepository) {}

  async withWorkspace<T>(
    file: StoredMediaSource,
    work: (workspace: MediaWorkspace) => Promise<T>,
  ): Promise<T> {
    const dir = await createMediaTempDir();
    try {
      const inputPath = await this.stageSource(dir, file);
      return await work({ dir, inputPath });
    } finally {
      await removeMediaTempDir(dir);
      this.logger.debug(`withWorkspace: fileId=${file.id} temp dir removed`);
    }
  }

  /**
   * `withWorkspace` for bytes that are not a stored row (the stateless media
   * read). Same temp-dir discipline: a fixed input name, removed in `finally`.
   */
  async withBufferWorkspace<T>(
    source: Buffer,
    work: (workspace: MediaWorkspace) => Promise<T>,
  ): Promise<T> {
    const dir = await createMediaTempDir();
    try {
      const inputPath = await writeMediaTempFile(dir, MEDIA_TEMP_INPUT_NAME, source);
      return await work({ dir, inputPath });
    } finally {
      await removeMediaTempDir(dir);
    }
  }

  /** ffprobe → facts, or the reason there are none. Never throws. */
  async probe(workspace: MediaWorkspace, signal?: AbortSignal): Promise<VideoProbeOutcome> {
    const result = await probeMediaFile(workspace.inputPath, signal);
    const failure = this.classifyProbeFailure(result);
    if (failure !== null) {
      this.logger.warn(`probe: failed reason=${failure} stderr=${result.stderr.slice(0, 200)}`);
      return { ok: false, reason: failure, detail: result.stderr.slice(0, 200) };
    }
    const summary = parseProbeOutput(result.stdout.toString('utf8'));
    if (summary === null) {
      this.logger.warn('probe: ffprobe output did not parse — treating as a corrupt container');
      return {
        ok: false,
        reason: VideoProcessingFailureReason.CORRUPT_CONTAINER,
        detail: 'unparseable probe output',
      };
    }
    this.logger.log(
      `probe: durationMs=${String(summary.durationMs)} ${String(summary.width)}x${String(summary.height)} video=${String(summary.videoCodec)} audio=${String(summary.audioCodec)} container=${String(summary.container)}`,
    );
    return { ok: true, summary };
  }

  /** One small JPEG ~10% into the clip, or null (a thumbnail is never fatal). */
  async extractThumbnail(
    workspace: MediaWorkspace,
    durationMs: number,
    signal?: AbortSignal,
  ): Promise<Buffer | null> {
    const at = Math.floor((durationMs * VIDEO_THUMBNAIL_POSITION_PERCENT) / 100);
    return this.extractJpeg(
      workspace,
      VIDEO_THUMBNAIL_TEMP_NAME,
      at,
      VIDEO_THUMBNAIL_MAX_WIDTH,
      VIDEO_THUMBNAIL_MAX_BYTES,
      signal,
    );
  }

  /** One JPEG frame at `timestampMs`, or null when ffmpeg failed or it is over `maxBytes`. */
  async extractFrame(
    workspace: MediaWorkspace,
    timestampMs: number,
    maxWidth: number,
    maxBytes: number,
  ): Promise<Buffer | null> {
    const name = `${VIDEO_FRAME_TEMP_PREFIX}${String(Math.floor(timestampMs))}${VIDEO_FRAME_TEMP_EXTENSION}`;
    return this.extractJpeg(workspace, name, timestampMs, maxWidth, maxBytes);
  }

  /** The first audio track as 16 kHz mono MP3, or null when it could not be pulled out. */
  async extractAudio(
    workspace: MediaWorkspace,
    durationMs: number,
    signal?: AbortSignal,
  ): Promise<Buffer | null> {
    const outputPath = mediaTempPath(workspace.dir, VIDEO_AUDIO_TEMP_NAME);
    const result = await extractAudioTrack(
      workspace.inputPath,
      outputPath,
      Math.ceil(durationMs / 1000),
      signal,
    );
    if (!this.succeeded(result)) {
      this.logger.warn(
        `extractAudio: status=${result.status} exit=${String(result.exitCode)} stderr=${result.stderr.slice(0, 200)}`,
      );
      return null;
    }
    const audio = await readMediaTempFile(outputPath, MAX_TRANSCRIBABLE_AUDIO_BYTES);
    this.logger.log(`extractAudio: derived track bytes=${String(audio?.length ?? 0)}`);
    return audio;
  }

  /**
   * The derived track's peak level in dBFS (ffmpeg `volumedetect`), or null
   * when it could not be measured. Null means "unknown", never "silent": the
   * caller then transcribes exactly as it did before detection existed.
   * Call only after `extractAudio` returned a track.
   */
  async measurePeakVolume(workspace: MediaWorkspace, signal?: AbortSignal): Promise<number | null> {
    const result = await detectAudioVolume(
      mediaTempPath(workspace.dir, VIDEO_AUDIO_TEMP_NAME),
      signal,
    );
    if (!this.succeeded(result)) {
      this.logger.warn(
        `measurePeakVolume: volumedetect failed status=${result.status} exit=${String(result.exitCode)} — proceeding to transcription`,
      );
      return null;
    }
    const peak = parseMaxVolumeDb(result.stderr);
    if (peak === null) {
      this.logger.warn('measurePeakVolume: no max_volume in output — proceeding to transcription');
      return null;
    }
    this.logger.log(`measurePeakVolume: max_volume=${String(peak)} dB`);
    return peak;
  }

  private async extractJpeg(
    workspace: MediaWorkspace,
    name: string,
    timestampMs: number,
    maxWidth: number,
    maxBytes: number,
    signal?: AbortSignal,
  ): Promise<Buffer | null> {
    const outputPath = mediaTempPath(workspace.dir, name);
    const result = await extractVideoFrame(
      workspace.inputPath,
      outputPath,
      timestampMs,
      maxWidth,
      signal,
    );
    if (!this.succeeded(result)) {
      this.logger.warn(
        `extractJpeg: at=${String(timestampMs)}ms status=${result.status} exit=${String(result.exitCode)}`,
      );
      return null;
    }
    return readMediaTempFile(outputPath, maxBytes);
  }

  private succeeded(result: MediaProcessResult): boolean {
    return result.status === MediaProcessStatus.EXITED && result.exitCode === 0;
  }

  private classifyProbeFailure(result: MediaProcessResult): VideoProcessingFailureReason | null {
    if (result.status === MediaProcessStatus.SPAWN_FAILED) {
      return VideoProcessingFailureReason.TOOL_UNAVAILABLE;
    }
    if (result.status === MediaProcessStatus.TIMED_OUT) {
      return VideoProcessingFailureReason.PROBE_TIMEOUT;
    }
    if (result.status === MediaProcessStatus.ABORTED) {
      return VideoProcessingFailureReason.PROCESSING_CANCELLED;
    }
    return this.succeeded(result) ? null : VideoProcessingFailureReason.CORRUPT_CONTAINER;
  }

  /**
   * Puts the uploaded bytes in the workspace. The copy on disk is the same bytes as the base64 in
   * `files.content` (rule 42 item 1) and the filesystem copies it without this process holding
   * them (2026-11-30: reading the column and decoding it held a 45 MB video about three times over
   * for every frames request). The column is the fallback when the disk copy cannot be read.
   */
  private async stageSource(dir: string, file: StoredMediaSource): Promise<string> {
    const target = mediaTempPath(dir, MEDIA_TEMP_INPUT_NAME);
    try {
      await copyStoredFile(file.storagePath, target);
      return target;
    } catch (error: unknown) {
      const content = file.content ?? (await this.filesRepository.findStoredContent(file.id));
      if (typeof content === 'string' && content.length > 0) {
        return writeMediaTempFile(dir, MEDIA_TEMP_INPUT_NAME, Buffer.from(content, 'base64'));
      }
      throw new MediaSourceUnreadableError(error instanceof Error ? error.message : 'unreadable');
    }
  }
}
