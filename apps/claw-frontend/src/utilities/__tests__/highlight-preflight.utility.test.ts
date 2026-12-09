import { afterEach, describe, expect, it, vi } from 'vitest';

import { HighlightUploadProblemKind } from '@/enums/highlight.enum';
import { probeHighlightMkv } from '@/utilities/highlight-mkv-probe.utility';
import { probeHighlightMp4 } from '@/utilities/highlight-mp4-probe.utility';
import {
  highlightDurationToleranceMs,
  highlightFactsProblem,
  highlightSniffContainer,
  runHighlightPreflight,
} from '@/utilities/highlight-preflight.utility';
import { probeHighlightWithVideoElement } from '@/utilities/highlight-video-element-probe.utility';

vi.mock('@/utilities/highlight-video-element-probe.utility', () => ({
  probeHighlightWithVideoElement: vi.fn(() =>
    Promise.resolve({ durationMs: null, width: null, height: null, hasVideo: null }),
  ),
}));

const unknown = { durationMs: null, width: null, height: null, hasVideo: null };
const limits = { maxSeconds: 14_400, maxBytes: null, maxHeight: 1080, maxPixels: 2_300_000 };

function join(...parts: (number[] | Uint8Array)[]): Uint8Array<ArrayBuffer> {
  return new Uint8Array(parts.flatMap((part) => [...part]));
}

const u16 = (value: number): number[] => [(value >> 8) & 255, value & 255];
const u32 = (value: number): number[] => [...u16(Math.floor(value / 65_536)), ...u16(value)];
const text = (value: string): number[] => [...value].map((letter) => letter.charCodeAt(0));
const zeros = (length: number): number[] => new Array<number>(length).fill(0);

function box(type: string, ...body: (number[] | Uint8Array)[]): Uint8Array {
  const payload = join(...body);
  return join(u32(payload.length + 8), text(type), payload);
}

function mvhd(seconds: number): Uint8Array {
  return box('mvhd', zeros(4), zeros(8), u32(1000), u32(seconds * 1000), zeros(8));
}

function trak(handler: string, width = 0, height = 0): Uint8Array {
  const hdlr = box('hdlr', zeros(8), text(handler), zeros(12));
  const stsd = box('stsd', zeros(32), zeros(8), u16(width), u16(height), zeros(8));
  return box('trak', box('mdia', hdlr, box('minf', box('stbl', stsd))));
}

function mp4(seconds: number, width: number, height: number): Blob {
  // The `moov` box at the END, after the media, as a recording writes it.
  return new Blob([
    join(
      box('ftyp', text('isom'), zeros(4)),
      box('mdat', zeros(5000)),
      box('moov', mvhd(seconds), trak('soun'), trak('vide', width, height)),
    ),
  ]);
}

function element(id: number[], body: Uint8Array | number[]): Uint8Array {
  // A two-byte size field.
  return join(id, [0x40 | (body.length >> 8), body.length & 255], body);
}

function float64(value: number): number[] {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setFloat64(0, value);
  return [...bytes];
}

function mkv(seconds: number, width: number, height: number, trackType = 1): Blob {
  const info = element([0x15, 0x49, 0xa9, 0x66], element([0x44, 0x89], float64(seconds * 1000)));
  const video = element([0xe0], join(element([0xb0], u16(width)), element([0xba], u16(height))));
  const entry = element([0xae], join(element([0x83], [trackType]), video));
  const tracks = element([0x16, 0x54, 0xae, 0x6b], entry);
  return new Blob([
    join(
      element([0x1a, 0x45, 0xdf, 0xa3], zeros(4)),
      element([0x18, 0x53, 0x80, 0x67], join(info, tracks)),
    ),
  ]);
}

afterEach(() => vi.clearAllMocks());

describe('container headers', () => {
  it('reads an MP4 whose moov is at the end, skipping the audio track', async () => {
    await expect(probeHighlightMp4(mp4(18_120, 1920, 1080))).resolves.toEqual({
      durationMs: 18_120_000,
      width: 1920,
      height: 1080,
      hasVideo: true,
    });
  });

  it('says an audio-only MP4 has no video', async () => {
    const blob = new Blob([join(box('moov', mvhd(10), trak('soun')))]);
    await expect(probeHighlightMp4(blob)).resolves.toMatchObject({ hasVideo: false });
  });

  it('reads Matroska segment info and the video track', async () => {
    await expect(probeHighlightMkv(mkv(90, 1280, 720))).resolves.toEqual({
      durationMs: 90_000,
      width: 1280,
      height: 720,
      hasVideo: true,
    });
    await expect(probeHighlightMkv(mkv(90, 0, 0, 2))).resolves.toMatchObject({ hasVideo: false });
  });

  it.each([
    ['empty', new Uint8Array(0)],
    ['a box of size 4 (no progress)', join(u32(4), text('moov'))],
    ['a box that claims more than the file', join(u32(0xffffffff), text('moov'), zeros(4))],
    ['an impossible 64-bit size', join(u32(1), text('moov'), u32(0xffffffff), u32(0xffffffff))],
    ['a truncated mvhd', box('moov', box('mvhd', zeros(6)))],
    ['thousands of empty boxes', join(...Array.from({ length: 6000 }, () => box('free')))],
    ['random bytes', Uint8Array.from({ length: 4096 }, (_, index) => (index * 131 + 7) % 256)],
    ['all ones', new Uint8Array(2048).fill(255)],
    ['all zeros', new Uint8Array(2048)],
  ])('never throws or hangs on %s', async (_name, bytes) => {
    const blob = new Blob([join(bytes)]);
    await expect(probeHighlightMp4(blob)).resolves.toBeDefined();
    await expect(probeHighlightMkv(blob)).resolves.toBeDefined();
  });

  it('never throws on any truncation of a good file', async () => {
    const good = await Promise.all([mp4(5, 640, 360), mkv(5, 640, 360)]);
    for (const blob of good) {
      for (let end = 0; end < 120; end += 3) {
        await expect(probeHighlightMp4(blob.slice(0, end))).resolves.toBeDefined();
        await expect(probeHighlightMkv(blob.slice(0, end))).resolves.toBeDefined();
      }
    }
  });
});

describe('the limits', () => {
  const facts = { durationMs: 60_000, width: 1920, height: 1080, hasVideo: true };

  it('mirrors the server tolerance: 5 s or 0.5%, the larger', () => {
    expect(highlightDurationToleranceMs(60_000)).toBe(5000);
    expect(highlightDurationToleranceMs(14_400_000)).toBe(72_000);
  });

  it('allows a length inside the tolerance and refuses one past it', () => {
    const inside = 14_400_000 + 72_000;
    expect(highlightFactsProblem({ ...facts, durationMs: inside }, limits)).toBeNull();
    expect(highlightFactsProblem({ ...facts, durationMs: 18_120_000 }, limits)).toEqual({
      kind: HighlightUploadProblemKind.TOO_LONG,
      value: 18_120,
      limit: 14_400,
    });
  });

  it('judges the smaller side and the pixel count, portrait like landscape', () => {
    expect(highlightFactsProblem({ ...facts, width: 1080, height: 1920 }, limits)).toBeNull();
    expect(highlightFactsProblem({ ...facts, width: 3840, height: 2160 }, limits)?.kind).toBe(
      HighlightUploadProblemKind.TOO_TALL,
    );
    expect(highlightFactsProblem({ ...facts, width: 3000, height: 1000 }, limits)?.kind).toBe(
      HighlightUploadProblemKind.TOO_MANY_PIXELS,
    );
  });

  it('never refuses a value that was not read, and refuses a file known to have no video', () => {
    expect(highlightFactsProblem(unknown, limits)).toBeNull();
    expect(highlightFactsProblem({ ...unknown, hasVideo: false }, limits)?.kind).toBe(
      HighlightUploadProblemKind.UNSUPPORTED,
    );
  });
});

describe('runHighlightPreflight', () => {
  it('knows the signatures the server accepts', () => {
    expect(highlightSniffContainer(join(zeros(4), text('ftyp')))).toBe('ISO_BMFF');
    expect(highlightSniffContainer(join([0x1a, 0x45, 0xdf, 0xa3]))).toBe('EBML');
    expect(highlightSniffContainer(join(text('PK'), zeros(10)))).toBeNull();
  });

  it('refuses a file that is not a video container', async () => {
    const result = await runHighlightPreflight(new Blob(['not a video at all']), limits);
    expect(result.problem?.kind).toBe(HighlightUploadProblemKind.UNSUPPORTED);
  });

  it('refuses a five hour video under a four hour limit without asking the player', async () => {
    const result = await runHighlightPreflight(mp4(18_120, 1920, 1080), limits);
    expect(result.problem?.kind).toBe(HighlightUploadProblemKind.TOO_LONG);
    expect(probeHighlightWithVideoElement).not.toHaveBeenCalled();
  });

  it('lets an unreadable length through and says it is unchecked', async () => {
    const blob = new Blob([join(box('ftyp', zeros(8)))]);
    await expect(runHighlightPreflight(blob, limits)).resolves.toEqual({
      problem: null,
      lengthUnchecked: true,
    });
    expect(probeHighlightWithVideoElement).toHaveBeenCalledTimes(1);
  });
});
