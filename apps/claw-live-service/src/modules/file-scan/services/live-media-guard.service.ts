import { constants } from 'node:fs';
import { type FileHandle, lstat, open } from 'node:fs/promises';

import { Injectable } from '@nestjs/common';

import {
  AUDIO_ONLY_CONTAINERS,
  FILE_SCAN_CAPTIONS,
  FILE_SCAN_HEAD_BYTES,
  FILE_SCAN_MAX_BYTES,
  FILE_SCAN_MEDIA,
  FILE_SCAN_STREAM_MAX_CONCURRENT,
  FILE_SCAN_WAV,
} from '../constants/file-scan.constants';
import { FileScanMediaClass } from '../enums/file-scan-media-class.enum';
import { LiveScanRoute } from '../enums/live-scan-route.enum';
import { liveScanRouteOf } from '../utilities/live-scan-route.utility';
import { FileScanVerdict } from '../enums/file-scan-verdict.enum';
import { LiveScanRefusalReason } from '../enums/live-scan-refusal-reason.enum';
import { FileScanClient } from '../clients/file-scan.client';
import { LiveScanRefusalError } from '../errors/live-scan-refusal.error';
import type { FileScanDeclaration, LiveImageKind } from '../types/file-scan.types';
import { liveImageSniff } from '../utilities/live-image-sniff.utility';
import { isRiffWave, liveMediaSniff } from '../utilities/live-media-sniff.utility';

/**
 * The one door for bytes a user or a third party hands Live before any parser, disk or queue sees them (owner
 * order 2026-12-03): browser audio chunks, HLS segments and downloaded recordings. Each is size-checked, sniffed by
 * its own first bytes (never a name or an extension), then scanned through file-service. It returns only for
 * bytes the scan called clean; every other end is a LiveScanRefusalError with a category, and a scan with no
 * verdict is UNAVAILABLE, never a pass. It reads and sends; it never stores a byte.
 */
@Injectable()
export class LiveMediaGuardService {
  /** Stream scans running in this process, whatever instance asked. */
  private static streaming = 0;

  constructor(private readonly scanner: FileScanClient) {}

  /** A browser capture chunk, before it is queued. */
  assertWav(wav: Buffer): Promise<void> {
    return this.check(wav, FILE_SCAN_WAV, isRiffWave(wav));
  }

  /** A segment (with its init segment) as fetched from the network, before it is written to disk. */
  assertMediaBytes(bytes: Buffer): Promise<void> {
    return this.check(bytes, FILE_SCAN_MEDIA, liveMediaSniff(bytes) !== null);
  }

  /** The picture of a linked post (ADR-271): sniffed by its content, scanned as the type it claims. */
  async assertImageBytes(bytes: Buffer): Promise<LiveImageKind> {
    const kind = liveImageSniff(bytes);
    if (kind === null) throw new LiveScanRefusalError(LiveScanRefusalReason.UNSUPPORTED);
    const declared = { filename: `image.${kind.extension}`, mimeType: kind.mimeType };
    await this.check(bytes, declared, true);
    return kind;
  }

  /** A linked video's caption file (ADR-271), before it is parsed. A NUL byte is not text. */
  assertCaptionBytes(bytes: Buffer): Promise<void> {
    return this.check(bytes, FILE_SCAN_CAPTIONS, !bytes.includes(0));
  }

  /**
   * A downloaded recording, before ffprobe or ffmpeg open it. Only a regular file (a link is never followed). The
   * sniff comes first; then, by size: up to 15,000,000 bytes the base64 route (the whole pipeline, no container-class
   * check), above that up to 1,600,000,000 the STREAM route (file-service pipes it to ClamAV as it is sent: the file is
   * never held whole here), above that TOO_LARGE, refused and never skipped. `mediaClass` is the caller's hint for an
   * ambiguous container (an MP4 or WebM may be sound only); a sound-only family is always declared audio.
   */
  async assertMediaFile(
    path: string,
    mediaClass: FileScanMediaClass = FileScanMediaClass.VIDEO,
  ): Promise<void> {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- the run's own temp directory
    const stats = await lstat(path).catch(() => null);
    if (stats === null || !stats.isFile() || stats.size === 0) {
      throw new LiveScanRefusalError(LiveScanRefusalReason.UNSUPPORTED);
    }
    const route = liveScanRouteOf(stats.size);
    if (route === LiveScanRoute.TOO_LARGE) {
      throw new LiveScanRefusalError(LiveScanRefusalReason.TOO_LARGE);
    }
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- the run's own temp directory, no link followed
    const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)).catch(
      () => null,
    );
    if (handle === null) throw new LiveScanRefusalError(LiveScanRefusalReason.UNSUPPORTED);
    try {
      if (route === LiveScanRoute.JSON) return await this.assertMediaBytes(await handle.readFile());
      await this.scanStreamed(path, await this.classOf(handle, mediaClass));
    } finally {
      await handle.close().catch(() => null);
    }
  }

  /** The sniff of a recording that is streamed, and the class to declare for it. Not media: refused here. */
  private async classOf(handle: FileHandle, hint: FileScanMediaClass): Promise<FileScanMediaClass> {
    const head = Buffer.alloc(FILE_SCAN_HEAD_BYTES);
    const { bytesRead } = await handle.read(head, 0, head.length, 0);
    const family = liveMediaSniff(head.subarray(0, bytesRead));
    if (family === null) throw new LiveScanRefusalError(LiveScanRefusalReason.UNSUPPORTED);
    return AUDIO_ONLY_CONTAINERS.includes(family) ? FileScanMediaClass.AUDIO : hint;
  }

  /**
   * One stream scan in flight in this process (`FILE_SCAN_STREAM_MAX_CONCURRENT`): a second is "no verdict" at once and
   * is asked again on its next poll, so recordings never starve each other or file-service's two slots.
   */
  private async scanStreamed(path: string, mediaClass: FileScanMediaClass): Promise<void> {
    if (LiveMediaGuardService.streaming >= FILE_SCAN_STREAM_MAX_CONCURRENT) {
      throw new LiveScanRefusalError(LiveScanRefusalReason.UNAVAILABLE);
    }
    LiveMediaGuardService.streaming += 1;
    try {
      const verdict = await this.scanner.streamScan(path, mediaClass);
      if (verdict === FileScanVerdict.CLEAN) return;
      throw new LiveScanRefusalError(
        verdict === FileScanVerdict.REJECTED
          ? LiveScanRefusalReason.REJECTED
          : LiveScanRefusalReason.UNAVAILABLE,
      );
    } finally {
      LiveMediaGuardService.streaming -= 1;
    }
  }

  private async check(
    bytes: Buffer,
    declaration: FileScanDeclaration,
    signatureOk: boolean,
  ): Promise<void> {
    if (bytes.length === 0) throw new LiveScanRefusalError(LiveScanRefusalReason.UNSUPPORTED);
    if (bytes.length > FILE_SCAN_MAX_BYTES) {
      throw new LiveScanRefusalError(LiveScanRefusalReason.TOO_LARGE);
    }
    if (!signatureOk) throw new LiveScanRefusalError(LiveScanRefusalReason.UNSUPPORTED);
    const verdict = await this.scanner.scan(bytes, declaration);
    if (verdict === FileScanVerdict.CLEAN) return;
    throw new LiveScanRefusalError(
      verdict === FileScanVerdict.REJECTED
        ? LiveScanRefusalReason.REJECTED
        : LiveScanRefusalReason.UNAVAILABLE,
    );
  }
}
