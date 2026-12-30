/* eslint-disable security/detect-non-literal-fs-filename -- temp dirs created by the spec itself */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { runBoundedProcess } from '../../../../common/utilities/process.utility';
import { LiveMode, LiveSourceKind } from '../../../../generated/prisma';
import { createRunMemory } from '../../utilities/run-memory.utility';
import { VisionManager } from '../../managers/vision.manager';
import { HlsChunkSource } from '../hls-chunk-source';
import { RecordedChunkSource } from '../recorded-chunk-source';

// The real-ffmpeg check of Live's three ffmpeg readers, through their own classes. It runs only with
// LIVE_FFMPEG_SPEC=1, on a Linux machine with the image's ffmpeg (the live-service container):
//   docker exec -e LIVE_FFMPEG_SPEC=1 claw-live-service npx vitest run \
//     src/modules/processing/workers/__tests__/live-ffmpeg-input.spec.ts
// A playlist or concat script that arrives as media must be refused (it would read another file of
// the machine, another run's media included), and every container Live really reads must still work.

const ENABLED = process.env['LIVE_FFMPEG_SPEC'] === '1';
/** 44 bytes of WAV header and nothing decoded. */
const EMPTY_WAV_BYTES = 44;
// The scan is proven in live-media-scan-sources.spec.ts. These specs prove what ffmpeg itself refuses (a playlist or
// concat script that got past every other check), so the guard is a clean fake here on purpose.
const cleanGuard = { assertMediaBytes: async () => {}, assertMediaFile: async () => {} };

const context = (mode: LiveMode) => ({
  lease: { runId: 'run-1', generation: 1 },
  streamId: 'st1',
  mode,
  sourceKind: LiveSourceKind.FIXTURE,
  sourceUrl: 'fixture:live-demo',
  declaredHost: null,
  startedAt: new Date(),
});

let root = '';

async function make(name: string, args: readonly string[]): Promise<string> {
  const path = join(root, name);
  const result = await runBoundedProcess(
    'ffmpeg',
    ['-hide_banner', '-loglevel', 'error', '-y', ...args, path],
    { timeoutMs: 60_000, maxOutputBytes: 64 * 1024 },
  );
  if (result.exitCode !== 0) throw new Error(`${name}: ${result.stderrTail}`);
  return path;
}

const picture = ['-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=10:duration=8'];
const tone = ['-f', 'lavfi', '-i', 'sine=frequency=330:duration=8'];
// A keyframe a second: a seek into a transport stream finds a picture, as in a real stream.
const h264 = ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-g', '10'];
const av = [...picture, ...tone, ...h264, '-c:a', 'aac', '-shortest'];

/** An ID3v2 tag, as HLS packed audio carries its timestamp in front of the AAC frames. */
function id3Tag(): Buffer {
  const frame = Buffer.concat([
    Buffer.from('TXXX', 'latin1'),
    Buffer.from([0, 0, 0, 6, 0, 0]),
    Buffer.from('\0a\0bcd', 'latin1'),
  ]);
  return Buffer.concat([Buffer.from([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, frame.length]), frame]);
}

type Sample = { name: string; video: boolean; bytes: () => Promise<Buffer> };

const encoded = (file: string, args: readonly string[]) => async (): Promise<Buffer> =>
  readFile(await make(file, args));

const SAMPLES: readonly Sample[] = [
  { name: 'MPEG-TS', video: true, bytes: encoded('a.ts', [...av, '-f', 'mpegts']) },
  { name: 'MPEG-TS audio only', video: false, bytes: encoded('b.ts', [...tone, '-c:a', 'aac']) },
  { name: 'MP4', video: true, bytes: encoded('c.mp4', av) },
  {
    name: 'fragmented MP4 (HLS init + segment)',
    video: true,
    bytes: encoded('d.mp4', [...av, '-movflags', 'frag_keyframe+empty_moov+default_base_moof']),
  },
  { name: 'M4A', video: false, bytes: encoded('e.m4a', [...tone, '-c:a', 'aac']) },
  {
    name: 'WebM VP8 + Opus',
    video: true,
    bytes: encoded('f.webm', [
      ...[...picture, ...tone, '-c:v', 'libvpx', '-deadline', 'realtime'],
      ...['-c:a', 'libopus', '-shortest'],
    ]),
  },
  { name: 'WebM audio only', video: false, bytes: encoded('g.webm', [...tone, '-c:a', 'libopus']) },
  { name: 'Matroska (merged download)', video: true, bytes: encoded('h.mkv', av) },
  { name: 'FLV', video: true, bytes: encoded('i.flv', av) },
  { name: 'raw AAC', video: false, bytes: encoded('j.aac', [...tone, '-c:a', 'aac']) },
  {
    name: 'packed AAC behind an ID3 tag',
    video: false,
    bytes: async () =>
      Buffer.concat([id3Tag(), await encoded('k.aac', [...tone, '-c:a', 'aac'])()]),
  },
  { name: 'MP3', video: false, bytes: encoded('l.mp3', [...tone, '-c:a', 'libmp3lame']) },
  { name: 'AC-3', video: false, bytes: encoded('m.ac3', [...tone, '-c:a', 'ac3']) },
  { name: 'E-AC-3', video: false, bytes: encoded('n.eac3', [...tone, '-c:a', 'eac3']) },
  { name: 'Ogg Opus', video: false, bytes: encoded('o.ogg', [...tone, '-c:a', 'libopus']) },
  { name: 'WAV', video: false, bytes: encoded('p.wav', tone) },
  { name: 'FLAC', video: false, bytes: encoded('q.flac', tone) },
];

/** Both name a file that is NOT this input: what another run left on the same disk. */
const HOSTILE: ReadonlyArray<readonly [string, (victim: string) => string]> = [
  [
    'an HLS playlist',
    (victim) =>
      `#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:9\n#EXT-X-MEDIA-SEQUENCE:0\n` +
      `#EXTINF:8.0,\n${victim}\n#EXT-X-ENDLIST\n`,
  ],
  ['a concat script', () => `ffconcat version 1.0\nfile 'victim.ts'\nduration 8\n`],
];

/** What the live HLS reader decodes out of one segment, through its real poll. */
async function hlsPcmBytes(segment: Buffer): Promise<{ pcm: number; file: string | null }> {
  const directory = await mkdtemp(join(root, 'hls-'));
  // The playlist script and the victim sit beside the segment, where another file could be.
  await writeFile(join(directory, 'victim.ts'), await readFile(join(root, 'victim.ts')));
  const playlist = '#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:0\n#EXTINF:8.0,\nseg0.ts\n#EXT-X-ENDLIST\n';
  const fixtures = {
    touch: () => {},
    readFile: async (_name: string, file: string) =>
      file === 'index.m3u8' ? Buffer.from(playlist) : segment,
  };
  const source = new HlsChunkSource(
    context(LiveMode.AUDIO),
    {} as never,
    fixtures as never,
    cleanGuard as never,
    directory,
  );
  const poll = await source.poll();
  const pcm = poll.chunks.reduce((sum, chunk) => sum + chunk.wav.length - EMPTY_WAV_BYTES, 0);
  return { pcm, file: poll.latestSegmentFile };
}

/** What the recorded reader gets from one downloaded file: its length, audio and one frame. */
async function recorded(bytes: Buffer): Promise<{ pcm: number; frame: Buffer | null }> {
  const directory = await mkdtemp(join(root, 'rec-'));
  const media = join(directory, 'media.mp4');
  await writeFile(join(directory, 'victim.ts'), await readFile(join(root, 'victim.ts')));
  await writeFile(media, bytes);
  const source = new RecordedChunkSource(
    context(LiveMode.AUDIO_VISION),
    { download: async () => media } as never,
    cleanGuard as never,
    directory,
    { watchUrl: 'https://example.com/v', summary: true, canAdvance: async () => true },
  );
  await source.poll();
  await new Promise((done) => setImmediate(done));
  const poll = await source.poll();
  return {
    pcm: poll.chunks.reduce((sum, chunk) => sum + chunk.wav.length - EMPTY_WAV_BYTES, 0),
    frame: poll.latestSegmentFile === null ? null : await readFile(poll.latestSegmentFile),
  };
}

/** The JPEG the vision step would send to a model for this file, or null. */
async function visionJpeg(path: string): Promise<Buffer | null> {
  let sent: Buffer | null = null;
  const manager = new VisionManager(
    { commit: async () => null } as never,
    {
      complete: async (_chain: unknown, request: { imageJpegBase64: string }) => {
        sent = Buffer.from(request.imageJpegBase64, 'base64');
        return { content: '{}', connector: 'none', model: 'none', latencyMs: 0 };
      },
    } as never,
    { active: async () => ({ version: 1, config: { visionModelChain: [] } }) } as never,
    { emit: async () => {} } as never,
    { translateCard: async () => {} } as never,
  );
  await manager.maybeSample(context(LiveMode.AUDIO_VISION), createRunMemory(0), path, 100_000);
  return sent;
}

const isJpeg = (bytes: Buffer | null): boolean => bytes?.[0] === 0xff && bytes[1] === 0xd8;

describe.runIf(ENABLED)('Live ffmpeg inputs, with real ffmpeg', () => {
  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'claw-live-ffmpeg-spec-'));
    await make('victim.ts', [...av, '-f', 'mpegts']);
  }, 60_000);

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  describe.each(SAMPLES)('real input: $name', ({ video, bytes }) => {
    it('is still read by the live HLS reader and the vision step', async () => {
      const segment = await bytes();
      const { pcm, file } = await hlsPcmBytes(segment);
      expect(pcm).toBeGreaterThan(16_000);
      const path = join(root, 'vision.bin');
      await writeFile(path, segment);
      expect(file).not.toBeNull();
      if (video) expect(isJpeg(await visionJpeg(path))).toBe(true);
    }, 60_000);

    it('is still read by the recorded reader, and its frame by the vision step', async () => {
      const result = await recorded(await bytes());
      expect(result.pcm).toBeGreaterThan(16_000);
      if (video) {
        expect(isJpeg(result.frame)).toBe(true);
        const frameFile = join(root, 'frame.jpg');
        await writeFile(frameFile, result.frame ?? Buffer.alloc(0));
        // The recorded run hands the vision step the JPEG it wrote itself.
        expect(isJpeg(await visionJpeg(frameFile))).toBe(true);
      }
    }, 60_000);
  });

  describe.each(HOSTILE)('hostile input: %s that arrives as media', (_name, script) => {
    const text = () => Buffer.from(script(join(root, 'victim.ts')));

    it('gives the live HLS reader no audio from the other file', async () => {
      expect((await hlsPcmBytes(text())).pcm).toBe(0);
    }, 60_000);

    it('ends a recorded run as unreadable instead of reading the other file', async () => {
      await expect(recorded(text())).rejects.toThrow('LIVE_RECORDED_UNREADABLE');
    }, 60_000);

    it('gives the vision step no frame from the other file', async () => {
      const path = join(root, 'hostile.bin');
      await writeFile(path, text());
      await writeFile(join(root, 'victim.ts'), await readFile(join(root, 'victim.ts')));
      expect(await visionJpeg(path)).toBeNull();
    }, 60_000);
  });
});
