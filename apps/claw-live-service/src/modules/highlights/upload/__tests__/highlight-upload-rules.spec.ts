import { HighlightErrorCode } from '@claw/shared-types';

import { HIGHLIGHT_CLAMD_MAX_STREAM_BYTES } from '../../contracts/constants/highlight-policy.constants';
import { highlightUploadMaxBytes } from '../../contracts/utilities/highlight-upload-limit.utility';
import {
  highlightUploadPartPath,
  highlightUploadSourcePath,
  highlightUploadWorkExtension,
  isHighlightUploadId,
} from '../../contracts/utilities/highlight-upload-path.utility';
import { HIGHLIGHT_UPLOAD_CHUNK_BYTES } from '../constants/highlight-upload.constants';
import {
  highlightUploadChunkCount,
  highlightUploadChunkLength,
  highlightUploadClaimIsPlausible,
  highlightUploadContainerOk,
  highlightUploadContentError,
  highlightUploadDailyCap,
  highlightUploadDayStart,
  highlightUploadEmptyBitmap,
  highlightUploadExtension,
  highlightUploadHasChunk,
  highlightUploadIsComplete,
  highlightUploadReceived,
  highlightUploadSizeFits,
} from '../utilities/highlight-upload-rules.utility';

const GIB = 1024 ** 3;
const CHUNK = HIGHLIGHT_UPLOAD_CHUNK_BYTES;

describe('upload size and chunks', () => {
  it('defaults to what ClamAV can scan (2,147,483,645 bytes), honours the policy and never passes the source cap', () => {
    // 4 GiB is the policy default, but a file above 2 GiB - 1 cannot be scanned, so it is never accepted (ADR-259).
    expect(highlightUploadMaxBytes({ maxSourceBytes: 8 * GIB })).toBe(
      HIGHLIGHT_CLAMD_MAX_STREAM_BYTES,
    );
    expect(HIGHLIGHT_CLAMD_MAX_STREAM_BYTES).toBe(2_147_483_645);
    expect(highlightUploadMaxBytes({ maxSourceBytes: 8 * GIB, maxUploadBytes: 20 * GIB })).toBe(
      2_147_483_645,
    );
    // 2 GiB is three bytes above what ClamAV scans, so it is clamped; 1 GiB is honoured.
    expect(highlightUploadMaxBytes({ maxSourceBytes: 8 * GIB, maxUploadBytes: 2 * GIB })).toBe(
      2_147_483_645,
    );
    expect(highlightUploadMaxBytes({ maxSourceBytes: 8 * GIB, maxUploadBytes: GIB })).toBe(GIB);
    expect(highlightUploadMaxBytes({ maxSourceBytes: GIB, maxUploadBytes: 2 * GIB })).toBe(GIB);
  });

  it('accepts only a plain positive integer inside the cap', () => {
    expect(highlightUploadSizeFits(1, GIB)).toBe(true);
    expect(highlightUploadSizeFits(GIB, GIB)).toBe(true);
    for (const bad of [0, -1, 1.5, Number.NaN, GIB + 1, Number.POSITIVE_INFINITY]) {
      expect(highlightUploadSizeFits(bad, GIB)).toBe(false);
    }
    // More chunks than the service holds, whatever the cap says.
    expect(highlightUploadSizeFits(7000 * CHUNK, 100 * GIB * 1000)).toBe(false);
  });

  it('cuts a file into equal chunks and a short last one', () => {
    expect(highlightUploadChunkCount(1)).toBe(1);
    expect(highlightUploadChunkCount(CHUNK)).toBe(1);
    expect(highlightUploadChunkCount(CHUNK + 1)).toBe(2);
    const size = BigInt(CHUNK * 2 + 7);
    expect(highlightUploadChunkLength(0, size, CHUNK, 3)).toBe(CHUNK);
    expect(highlightUploadChunkLength(2, size, CHUNK, 3)).toBe(7);
    expect(highlightUploadChunkLength(3, size, CHUNK, 3)).toBeNull();
    expect(highlightUploadChunkLength(-1, size, CHUNK, 3)).toBeNull();
    expect(highlightUploadChunkLength(1.5, size, CHUNK, 3)).toBeNull();
    expect(highlightUploadChunkLength(0, BigInt(CHUNK), CHUNK, 1)).toBe(CHUNK);
  });

  it('keeps one bit a chunk in set_bit order', () => {
    const bitmap = highlightUploadEmptyBitmap(10);
    expect(bitmap).toHaveLength(2);
    bitmap[0] = 0b0000_0101;
    bitmap[1] = 0b0000_0010;
    expect(highlightUploadReceived(bitmap, 10)).toEqual([0, 2, 9]);
    expect(highlightUploadHasChunk(bitmap, 1)).toBe(false);
    expect(highlightUploadHasChunk(bitmap, 99)).toBe(false);
    expect(highlightUploadIsComplete(bitmap, 10)).toBe(false);
    expect(highlightUploadIsComplete(new Uint8Array([0xff, 0x03]), 10)).toBe(true);
  });
});

describe('who may start an upload', () => {
  it('counts three a job a day, never fewer than five', () => {
    expect(highlightUploadDailyCap({ jobsPerDay: 0 })).toBe(5);
    expect(highlightUploadDailyCap({ jobsPerDay: 1 })).toBe(5);
    expect(highlightUploadDailyCap({ jobsPerDay: 4 })).toBe(12);
  });

  it('starts the day at midnight UTC', () => {
    expect(highlightUploadDayStart(new Date('2026-12-02T23:59:59Z')).toISOString()).toBe(
      '2026-12-02T00:00:00.000Z',
    );
  });
});

describe('extension and content', () => {
  it('takes mp4, mov, webm and mkv, in any case, with or without a dot, and nothing else', () => {
    expect(highlightUploadExtension('MP4')).toBe('mp4');
    expect(highlightUploadExtension('.mov')).toBe('mov');
    expect(highlightUploadExtension(' webm ')).toBe('webm');
    for (const bad of ['', 'exe', 'avi', 'ts', 'm3u8', 'mp4.exe', '../mp4', 'mp4/', '..']) {
      expect([bad, highlightUploadExtension(bad)]).toEqual([bad, null]);
    }
  });

  it('knows an MP4/MOV or Matroska/WebM container and nothing else', () => {
    for (const name of ['mov,mp4,m4a,3gp,3g2,mj2', 'matroska,webm', 'webm', 'matroska']) {
      expect(highlightUploadContainerOk(name)).toBe(true);
    }
    for (const name of ['mpegts', 'flv', 'wav', 'hls', 'image2', 'concat', '', null, undefined]) {
      expect(highlightUploadContainerOk(name)).toBe(false);
    }
  });

  it('refuses a claimed length the bytes cannot hold', () => {
    expect(highlightUploadClaimIsPlausible(10_000_000n, 600_000)).toBe(true);
    expect(highlightUploadClaimIsPlausible(1000n, 21_600_000)).toBe(false);
    expect(highlightUploadClaimIsPlausible(0n, 1000)).toBe(false);
  });

  it('judges a probed file: container first, then video, then plausibility', () => {
    const info = {
      durationMs: 60_000,
      width: 1920,
      height: 1080,
      framesPerSecond: 30,
      videoCodec: 'h264',
      audioCodec: 'aac',
      formatName: 'mov,mp4',
      hasVideo: true,
      hasAudio: true,
      bytes: 10_000_000n,
    };
    expect(highlightUploadContentError(info)).toBeNull();
    expect(highlightUploadContentError({ ...info, formatName: 'mpegts' })).toBe(
      HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED,
    );
    expect(highlightUploadContentError({ ...info, hasVideo: false })).toBe(
      HighlightErrorCode.HIGHLIGHT_SOURCE_NO_VIDEO,
    );
    expect(highlightUploadContentError({ ...info, bytes: 10n })).toBe(
      HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE,
    );
  });
});

describe('paths', () => {
  it('builds them from a plain id only, under uploads, with fixed file names', () => {
    expect(highlightUploadSourcePath('/v', 'abc_123')).toMatch(
      /uploads[\\/]abc_123[\\/]source\.bin$/u,
    );
    expect(highlightUploadPartPath('/v', 'abc')).toMatch(/upload\.part$/u);
    for (const id of ['', '..', '../x', 'a/b', 'a\\b', 'a b', 'x'.repeat(129), 'a\0b']) {
      expect([id, isHighlightUploadId(id)]).toEqual([id, false]);
      expect([id, highlightUploadSourcePath('/v', id)]).toEqual([id, null]);
    }
  });

  it('names the work file from the container, never from a file name', () => {
    expect(highlightUploadWorkExtension('mov,mp4,m4a,3gp,3g2,mj2')).toBe('mp4');
    expect(highlightUploadWorkExtension('matroska,webm')).toBe('webm');
    expect(highlightUploadWorkExtension('matroska')).toBe('mkv');
    expect(highlightUploadWorkExtension(null)).toBe('mp4');
  });
});
