import { lstat } from 'node:fs/promises';
import { join } from 'node:path';

import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { runBoundedProcess } from '../../../common/utilities/process.utility';
import { highlightFfmpegInput } from '../../highlights/media/utilities/highlight-ffmpeg-args.utility';
import {
  PLATFORM_MEDIA_BYTES_PER_MB,
  PLATFORM_MEDIA_DURATION_SLACK_SECONDS,
  PLATFORM_MEDIA_FFMPEG,
  PLATFORM_MEDIA_FFPROBE,
  PLATFORM_MEDIA_FILE_NAME,
  PLATFORM_MEDIA_INPUT_FORMATS,
  PLATFORM_MEDIA_MIME,
  PLATFORM_MEDIA_TOOL_MAX_OUTPUT_BYTES,
} from '../constants/platform-media.constants';
import { PlatformMediaFormat } from '../enums/platform-media-format.enum';
import { PlatformMediaRefusal } from '../enums/platform-media-refusal.enum';
import { PlatformMediaError } from '../errors/platform-media.error';
import { platformMediaProbeSchema } from '../schemas/platform-media-probe.schema';
import type {
  PlatformMediaConvertRequest,
  PlatformMediaOutput,
  PlatformMediaProbed,
} from '../types/platform-media.types';
import {
  platformMediaConvertArgs,
  platformMediaProbeArgs,
} from '../utilities/platform-media-args.utility';

/**
 * One scanned download to the asked format, then reopened with ffprobe before it counts: the right
 * streams, the length inside the limit, the size inside the limit. Never a renamed file.
 */
@Injectable()
export class PlatformMediaConvertManager {
  async convert(request: PlatformMediaConvertRequest): Promise<PlatformMediaOutput> {
    const { format, limits, signal } = request;
    const wantsVideo = format === PlatformMediaFormat.MP4;
    const source = await this.probe(request.input, signal);
    this.assertStreams(source, wantsVideo);
    this.assertDuration(source.durationSeconds, limits.maxSeconds);
    const expectedSeconds = await this.expectedSeconds(request, source, wantsVideo);
    this.assertDuration(expectedSeconds, limits.maxSeconds);

    // eslint-disable-next-line security/detect-object-injection -- an enum key of a constant
    const output = join(request.directory, PLATFORM_MEDIA_FILE_NAME[format]);
    const result = await runBoundedProcess(
      PLATFORM_MEDIA_FFMPEG,
      platformMediaConvertArgs({
        input: request.input,
        output,
        format,
        maxHeight: limits.maxHeight,
        provenance: request.provenance,
      }),
      {
        // A backstop: the request's own signal is the deadline.
        timeoutMs: limits.maxSeconds * 1000 + 60_000,
        maxOutputBytes: PLATFORM_MEDIA_TOOL_MAX_OUTPUT_BYTES,
        signal,
      },
    );
    if (result.exitCode !== 0) throw new PlatformMediaError(PlatformMediaRefusal.VERIFY_FAILED);
    const bytes = await this.sizeOf(output, limits.maxBytes);
    const made = await this.probe(output, signal);
    this.assertStreams(made, wantsVideo);
    if (made.durationSeconds === 0)
      throw new PlatformMediaError(PlatformMediaRefusal.VERIFY_FAILED);
    this.assertDuration(made.durationSeconds, limits.maxSeconds);
    // A cut-short result is not a result.
    if (made.durationSeconds + PLATFORM_MEDIA_DURATION_SLACK_SECONDS < expectedSeconds) {
      throw new PlatformMediaError(PlatformMediaRefusal.VERIFY_FAILED);
    }
    return {
      path: output,
      // eslint-disable-next-line security/detect-object-injection -- an enum key of a constant
      mimeType: PLATFORM_MEDIA_MIME[format],
      bytes,
      durationSeconds: Math.round(made.durationSeconds),
    };
  }

  /**
   * How long the result has to be. A file's own length is its longest stream, so sound that ends
   * before the picture is held to the sound's length. Matroska and WebM give a stream no length, and
   * a live-muxed WebM not even the file one: then the track is played to its end and counted.
   */
  private async expectedSeconds(
    request: PlatformMediaConvertRequest,
    source: PlatformMediaProbed & { audioSeconds: number | null },
    wantsVideo: boolean,
  ): Promise<number> {
    const { durationSeconds, audioSeconds, hasVideo } = source;
    if (durationSeconds > 0 && (wantsVideo || !hasVideo)) return durationSeconds;
    if (!wantsVideo && audioSeconds !== null) return audioSeconds;
    if (durationSeconds > 0) {
      // Only the file's length is known, so a download that stops early shows here or nowhere.
      const whole = await this.playedSeconds(request, [
        '-map',
        '0:V?',
        '-map',
        '0:a?',
        '-c',
        'copy',
      ]);
      if (whole + PLATFORM_MEDIA_DURATION_SLACK_SECONDS < durationSeconds) {
        throw new PlatformMediaError(PlatformMediaRefusal.VERIFY_FAILED);
      }
    }
    return this.playedSeconds(
      request,
      wantsVideo
        ? ['-map', '0:V:0', '-c', 'copy']
        : // Counted in samples: a late start or a gap is not sound.
          ['-map', '0:a:0', '-af', 'asetpts=N/SR/TB'],
    );
  }

  /** Reads the chosen streams to their end, or just past the limit, and writes nothing. */
  private async playedSeconds(
    { input, limits, signal }: PlatformMediaConvertRequest,
    streams: readonly string[],
  ): Promise<number> {
    const stopAfter = limits.maxSeconds + PLATFORM_MEDIA_DURATION_SLACK_SECONDS + 1;
    const result = await runBoundedProcess(
      PLATFORM_MEDIA_FFMPEG,
      [
        ...['-nostdin', '-v', 'error', '-stats_period', '60', '-progress', 'pipe:1'],
        ...highlightFfmpegInput(input, [], PLATFORM_MEDIA_INPUT_FORMATS),
        ...['-threads', '1', '-sn', '-dn', ...streams, '-t', String(stopAfter), '-f', 'null', '-'],
      ],
      {
        timeoutMs: limits.maxSeconds * 1000 + 60_000,
        maxOutputBytes: PLATFORM_MEDIA_TOOL_MAX_OUTPUT_BYTES,
        signal,
      },
    );
    const report = result.stdout.toString('utf8');
    // The last block of the report; "N/A" when nothing was played.
    const last = report.slice(report.lastIndexOf('out_time_us=')).split(/[=\n]/u, 2)[1];
    const seconds = Number(last) / 1_000_000;
    if (result.exitCode !== 0 || !(seconds > 0)) {
      throw new PlatformMediaError(PlatformMediaRefusal.VERIFY_FAILED);
    }
    return seconds;
  }

  private async sizeOf(path: string, maxBytes: number): Promise<number> {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- this run's own temp directory
    const stats = await lstat(path).catch(() => null);
    if (stats === null || !stats.isFile() || stats.size === 0) {
      throw new PlatformMediaError(PlatformMediaRefusal.VERIFY_FAILED);
    }
    if (stats.size > maxBytes) {
      throw new PlatformMediaError(
        PlatformMediaRefusal.TOO_LARGE,
        Math.floor(maxBytes / PLATFORM_MEDIA_BYTES_PER_MB),
      );
    }
    return stats.size;
  }

  /** `durationSeconds` is 0 and `audioSeconds` null when the file's header does not say. */
  private async probe(
    path: string,
    signal: AbortSignal,
  ): Promise<PlatformMediaProbed & { audioSeconds: number | null }> {
    const result = await runBoundedProcess(
      PLATFORM_MEDIA_FFPROBE,
      // ffprobe adds the entries of every `-show_entries` it is given.
      ['-show_entries', 'stream=duration', ...platformMediaProbeArgs(path)],
      { timeoutMs: 15_000, maxOutputBytes: PLATFORM_MEDIA_TOOL_MAX_OUTPUT_BYTES, signal },
    );
    const parsed = result.exitCode === 0 ? this.parse(result.stdout.toString('utf8')) : null;
    if (parsed === null) throw new PlatformMediaError(PlatformMediaRefusal.VERIFY_FAILED);
    return parsed;
  }

  private parse(text: string): (PlatformMediaProbed & { audioSeconds: number | null }) | null {
    const seconds = z.object({ duration: z.coerce.number().positive().nullable().catch(null) });
    const { streams: streamsSchema } = platformMediaProbeSchema.shape;
    try {
      const { format, streams } = z
        .object({
          format: seconds,
          streams: z.array(streamsSchema.element.extend(seconds.shape)),
        })
        .parse(JSON.parse(text));
      return {
        durationSeconds: format.duration ?? 0,
        audioSeconds: streams.find((stream) => stream.codec_type === 'audio')?.duration ?? null,
        hasAudio: streams.some((stream) => stream.codec_type === 'audio'),
        // Cover art is a "video stream" but not a video.
        hasVideo: streams.some(
          (stream) => stream.codec_type === 'video' && stream.disposition?.attached_pic !== 1,
        ),
      };
    } catch {
      return null;
    }
  }

  private assertStreams(probed: PlatformMediaProbed, wantsVideo: boolean): void {
    if (wantsVideo && !probed.hasVideo) {
      throw new PlatformMediaError(PlatformMediaRefusal.NO_VIDEO_TRACK);
    }
    if (!wantsVideo && !probed.hasAudio) {
      throw new PlatformMediaError(PlatformMediaRefusal.NO_AUDIO_TRACK);
    }
  }

  private assertDuration(seconds: number, max: number): void {
    if (seconds > max + PLATFORM_MEDIA_DURATION_SLACK_SECONDS) {
      throw new PlatformMediaError(PlatformMediaRefusal.TOO_LONG, max);
    }
  }
}
