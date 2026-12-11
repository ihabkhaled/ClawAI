import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { HighlightAspect, HighlightRenditionAspect, Locale } from '@claw/shared-types';

import { runBoundedProcess } from '../../../../common/utilities/process.utility';
import type { MediaToolPort } from '../../contracts/ports/highlight-media-tool.port';
import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import type { UnitDoneOutcome } from '../../contracts/types/highlight-stage.types';
import { HIGHLIGHT_FFMPEG_INPUT_GUARD } from '../constants/highlight-ffmpeg.constants';
import type { HighlightClaimedEdit } from '../types/highlight-clip-edit.types';
import type { HighlightRenderedResult } from '../types/highlight-render.types';
import { highlightAssDocument } from '../utilities/highlight-caption-ass.utility';
import { highlightCaptionCues } from '../utilities/highlight-caption-timing.utility';
import { highlightFilterPath } from '../utilities/highlight-ffmpeg-filter.utility';
import { HIGHLIGHT_CAPTION_SAMPLES } from './support/highlight-caption-samples';
import { HighlightRenderWorld } from './support/highlight-render-world';

// The real-ffmpeg check. It runs only with HIGHLIGHT_FFMPEG_SPEC=1, on a Linux machine with the
// image's ffmpeg and fonts (the live container). HIGHLIGHT_FFMPEG_OUT, when set, receives the
// rendered files and one golden frame per language and shape for a person to look at.

const ENABLED = process.env['HIGHLIGHT_FFMPEG_SPEC'] === '1';
const OUT = process.env['HIGHLIGHT_FFMPEG_OUT'];
const BACKSLASH = String.fromCharCode(92);

async function tool(command: string, args: string[]): Promise<{ stdout: string; stderr: string }> {
  const result = await runBoundedProcess(command, args, {
    timeoutMs: 120_000,
    maxOutputBytes: 1024 * 1024,
  });
  if (result.exitCode !== 0) throw new Error(`${command} failed: ${result.stderrTail}`);
  return { stdout: result.stdout.toString('utf8'), stderr: result.stderrTail };
}

type Probe = {
  format: { duration: string; tags?: Record<string, string> };
  streams: {
    codec_type: string;
    codec_name: string;
    profile?: string;
    pix_fmt?: string;
    width?: number;
    height?: number;
    avg_frame_rate?: string;
    sample_rate?: string;
    channels?: number;
    sample_aspect_ratio?: string;
  }[];
};

async function probe(path: string): Promise<Probe> {
  const { stdout } = await tool('ffprobe', [
    ...['-v', 'error', ...HIGHLIGHT_FFMPEG_INPUT_GUARD.slice(0, 2)],
    ...['-print_format', 'json', '-show_format', '-show_streams', path],
  ]);
  return JSON.parse(stdout) as Probe;
}

const realTools = {
  probeFile: async (path: string) => {
    const info = await probe(path);
    const video = info.streams.find((stream) => stream.codec_type === 'video');
    const audio = info.streams.find((stream) => stream.codec_type === 'audio');
    const [top, bottom] = (video?.avg_frame_rate ?? '0/1').split('/');
    return {
      durationMs: Math.round(Number(info.format.duration) * 1000),
      width: video?.width ?? null,
      height: video?.height ?? null,
      framesPerSecond: Number(top) / Number(bottom),
      videoCodec: video?.codec_name ?? null,
      audioCodec: audio?.codec_name ?? null,
      hasVideo: video !== undefined,
      hasAudio: audio !== undefined,
      bytes: 0n,
    };
  },
} as unknown as MediaToolPort;

async function source(path: string, size: string, withAudio: boolean): Promise<void> {
  await tool('ffmpeg', [
    ...['-hide_banner', '-loglevel', 'error', '-y'],
    ...['-f', 'lavfi', '-i', `testsrc2=size=${size}:rate=30:duration=14`],
    ...(withAudio
      ? ['-f', 'lavfi', '-i', 'sine=frequency=330:duration=14', '-af', 'volume=0.2']
      : []),
    ...['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p'],
    ...(withAudio ? ['-c:a', 'aac', '-shortest'] : []),
    ...['-metadata', 'title=private source title', '-f', 'matroska', path],
  ]);
}

async function keep(from: string, name: string): Promise<void> {
  if (OUT === undefined) return;
  await mkdir(OUT, { recursive: true });
  await copyFile(from, join(OUT, name));
}

describe.skipIf(!ENABLED)('RENDER with the real ffmpeg', () => {
  let world: HighlightRenderWorld;

  beforeEach(async () => {
    world = await HighlightRenderWorld.start();
    world.realTools = realTools;
    // Ten seconds of a 14 s source.
    Object.assign(world.clips.rows[0]!, { startMs: 2000, endMs: 12_000 });
    world.transcript.add({
      jobId: 'job1',
      startMs: 2500,
      endMs: 6500,
      text: `PlayerOne wins {${BACKSLASH}an8}{${BACKSLASH}fs200}the last round`,
      language: 'en',
    });
    world.transcript.add({
      jobId: 'job1',
      startMs: 7000,
      endMs: 11_000,
      text: 'what an unbelievable performance that was',
      language: 'en',
    });
  });

  afterEach(async () => {
    await world.stop();
  });

  async function render(aspect: string, maxOutputHeight = 1080) {
    const context = world.context({ outputLanguage: Locale.EN, aspect: HighlightAspect.BOTH });
    context.plan.maxOutputHeight = maxOutputHeight;
    context.job.durationMs = 14_000;
    const fractions: number[] = [];
    const started = Date.now();
    const outcome = await world
      .stage()
      .runUnit(context, world.unit(aspect), new AbortController().signal, (value) =>
        fractions.push(value),
      );
    expect(outcome.kind).toBe(HighlightUnitOutcomeKind.DONE);
    const result = (outcome as UnitDoneOutcome).result as unknown as HighlightRenderedResult;
    return { result, outcome, fractions, wallMs: Date.now() - started };
  }

  it.each([
    ['PORTRAIT', '1920x1080', 1080, 1920, 'FIT_BLUR', true],
    ['LANDSCAPE', '1920x1080', 1920, 1080, 'PASSTHROUGH', true],
    ['PORTRAIT', '720x1280', 720, 1280, 'PASSTHROUGH', false],
    ['LANDSCAPE', '720x1280', 1280, 720, 'FIT_BLUR', false],
  ])(
    'makes a valid %s clip from a %s source',
    async (aspect, size, width, height, layout, withAudio) => {
      await source(world.sourcePath, size, withAudio);
      const { result, outcome, fractions, wallMs } = await render(aspect);
      expect(outcome).toMatchObject({ degraded: false });
      expect(result).toMatchObject({ width, height, layout, fps: 30 });
      expect(result.loudnessNormalized).toBe(withAudio);
      const video = join(world.root, result.videoFile.relativePath);
      const info = await probe(video);
      expect(info.streams.map((stream) => stream.codec_type).sort()).toEqual(['audio', 'video']);
      expect(info.streams.find((stream) => stream.codec_type === 'video')).toMatchObject({
        codec_name: 'h264',
        profile: 'High',
        pix_fmt: 'yuv420p',
        width,
        height,
        avg_frame_rate: '30/1',
        sample_aspect_ratio: '1:1',
      });
      expect(info.streams.find((stream) => stream.codec_type === 'audio')).toMatchObject({
        codec_name: 'aac',
        sample_rate: '48000',
        channels: 2,
      });
      expect(Math.abs(Number(info.format.duration) - 10)).toBeLessThan(0.1);
      expect(info.format.tags?.['title']).toBeUndefined();
      // faststart: the index comes before the media.
      const bytes = await tool('sh', [
        '-c',
        `head -c 65536 "${video}" | grep -abo -m1 moov || true`,
      ]);
      expect(bytes.stdout).toContain('moov');
      expect(fractions.length).toBeGreaterThan(0);
      expect(fractions).toEqual([...fractions].sort((left, right) => left - right));
      expect(await world.workLeftovers()).toEqual([]);

      expect(result.thumbnailFile).not.toBeNull();
      const thumbnail = join(world.root, result.thumbnailFile!.relativePath);
      expect(result.thumbnailFile!.bytes).toBeLessThanOrEqual(2 * 1024 * 1024);
      expect((await probe.call(null, video)).streams.length).toBe(2);
      const name = `${aspect.toLowerCase()}-from-${size}`;
      await keep(video, `${name}.mp4`);
      await keep(thumbnail, `${name}-thumbnail.jpg`);
      const frame = join(world.root, 'frame.jpg');
      await tool('ffmpeg', [
        ...['-hide_banner', '-loglevel', 'error', '-y', '-ss', '2', '-i', video],
        ...['-frames:v', '1', '-q:v', '3', frame],
      ]);
      await keep(frame, `${name}-frame.jpg`);
      process.stdout.write(
        `render ${name}: wall ${String(wallMs)} ms, ${String(result.videoFile.bytes)} bytes, thumbnail ${String(result.thumbnailFile!.bytes)} bytes\n`,
      );
    },
    180_000,
  );

  it('levels speech-like sound to about -14 LUFS', async () => {
    await source(world.sourcePath, '640x360', true);
    const { result } = await render('LANDSCAPE', 720);
    const { stderr } = await tool('ffmpeg', [
      ...['-hide_banner', '-nostats', '-i', join(world.root, result.videoFile.relativePath)],
      ...['-vn', '-af', 'loudnorm=print_format=json', '-f', 'null', '-'],
    ]);
    const integrated = Number(/"input_i" : "(-?[\d.]+)"/u.exec(stderr)?.[1]);
    process.stdout.write(`loudness after render: ${String(integrated)} LUFS\n`);
    expect(Math.abs(integrated - -14)).toBeLessThan(1.5);
  }, 180_000);

  it.each([
    ['SQUARE', 'FILL', true, 1080, 1080],
    ['PORTRAIT', 'FILL', false, 1080, 1920],
    ['PORTRAIT', 'FIT', true, 1080, 1920],
  ])(
    're-cuts a clip as %s %s (captions %s) from other times',
    async (aspect, framing, captions, width, height) => {
      // A flat wide picture whose only detail is on the right.
      await tool('ffmpeg', [
        ...['-hide_banner', '-loglevel', 'error', '-y'],
        ...['-f', 'lavfi', '-i', 'color=c=0x606060:s=1920x1080:r=30:d=14'],
        ...['-f', 'lavfi', '-i', 'testsrc2=s=420x700:r=30:d=14'],
        ...['-f', 'lavfi', '-i', 'sine=frequency=440:duration=14'],
        ...['-filter_complex', '[0][1]overlay=1420:190[v]', '-map', '[v]', '-map', '2:a'],
        ...['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac'],
        ...['-f', 'matroska', world.sourcePath],
      ]);
      world.transcript.rows.length = 0;
      world.transcript.add({
        jobId: 'job1',
        startMs: 3000,
        endMs: 9000,
        text: 'مرحبا بكم في هذا المقطع، لقد فاز اللاعب بالجولة 3 من 5!',
        language: 'ar',
      });
      const edit = {
        id: 'edit1',
        jobId: 'job1',
        clipId: 'clip1',
        userId: 'alice',
        startMs: 3000,
        endMs: 9000,
        aspect,
        framing,
        captions,
        renderVersion: 2,
        generation: 1,
        attempts: 1,
      } as unknown as HighlightClaimedEdit;

      await world.edits().run(edit, new AbortController().signal);

      const [rendition] = world.renditions.rows;
      expect(rendition).toMatchObject({ id: 'edit1', status: 'READY', width, height });
      const stored = world.assets.rows.find((row) => row['kind'] === 'CLIP_VIDEO');
      const video = join(world.root, String(stored?.['relativePath']));
      const info = await probe(video);
      expect(info.streams.find((stream) => stream.codec_type === 'video')).toMatchObject({
        width,
        height,
      });
      expect(Math.abs(Number(info.format.duration) - 6)).toBeLessThan(0.1);
      const frame = join(world.root, 'frame.jpg');
      await tool('ffmpeg', [
        ...['-hide_banner', '-loglevel', 'error', '-y', '-ss', '2', '-i', video],
        ...['-frames:v', '1', '-q:v', '3', frame],
      ]);
      await keep(frame, `recut-${aspect.toLowerCase()}-${framing.toLowerCase()}-frame.jpg`);
      await keep(video, `recut-${aspect.toLowerCase()}-${framing.toLowerCase()}.mp4`);
      expect(await world.workLeftovers()).toEqual([]);
      expect(world.charges).toEqual([]);
    },
    180_000,
  );

  it.each([
    [
      'an HLS playlist',
      '#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXTINF:1,\n/etc/hostname\n#EXT-X-ENDLIST\n',
    ],
    ['a concat script', "ffconcat version 1.0\nfile '/etc/hostname'\n"],
  ])(
    'refuses %s disguised as the source',
    async (_label, content) => {
      await writeFile(world.sourcePath, content);
      world.realTools = {
        probeFile: async () => ({
          durationMs: 14_000,
          width: 1920,
          height: 1080,
          framesPerSecond: 30,
          videoCodec: 'h264',
          audioCodec: null,
          hasVideo: true,
          hasAudio: false,
          bytes: 1n,
        }),
      } as unknown as MediaToolPort;
      await expect(render('PORTRAIT')).rejects.toMatchObject({ code: 'HIGHLIGHT_RENDER_FAILED' });
      expect(await world.storedFiles()).toEqual([]);
    },
    60_000,
  );

  it('stops a running encode when it is aborted', async () => {
    await source(world.sourcePath, '1920x1080', true);
    const controller = new AbortController();
    const context = world.context();
    context.job.durationMs = 14_000;
    const running = world
      .stage()
      .runUnit(context, world.unit('PORTRAIT'), controller.signal, () => controller.abort());
    await expect(running).rejects.toThrow(/abort/iu);
    expect(await world.workLeftovers()).toEqual([]);
    expect(await world.storedFiles()).toEqual([]);
    expect(world.charges.map((entry) => entry.result)).toEqual(['released']);
  }, 120_000);

  it.each(Object.entries(HIGHLIGHT_CAPTION_SAMPLES))(
    'shapes %s captions in both shapes with a glyph for every character',
    async (language, sample) => {
      for (const aspect of [
        HighlightRenditionAspect.PORTRAIT,
        HighlightRenditionAspect.LANDSCAPE,
      ]) {
        const frame =
          aspect === HighlightRenditionAspect.PORTRAIT
            ? { width: 1080, height: 1920 }
            : { width: 1920, height: 1080 };
        const cues = highlightCaptionCues(
          [{ startMs: 0, endMs: 4000, text: sample }],
          language,
          aspect,
        );
        const ass = join(world.root, 'golden.ass');
        await writeFile(
          ass,
          highlightAssDocument({ cues: cues.slice(0, 1), language, aspect, frame }),
          'utf8',
        );
        const image = join(world.root, 'golden.png');
        // libass reports a missing glyph only in its log, and still succeeds.
        const log: string[] = [];
        const run = await runBoundedProcess(
          'ffmpeg',
          [
            ...['-hide_banner', '-nostats', '-loglevel', 'verbose', '-y', '-f', 'lavfi'],
            ...['-i', `color=c=0x305070:s=${String(frame.width)}x${String(frame.height)}:d=0.2`],
            ...['-vf', `ass=filename=${highlightFilterPath(ass)}:shaping=complex`],
            ...['-frames:v', '1', '-f', 'image2', '-update', '1', image],
          ],
          {
            timeoutMs: 60_000,
            maxOutputBytes: 1024,
            onStderrLine: (line) => {
              if (/fontselect|Glyph|fallback/u.test(line))
                log.push(line.replace(/^\[[^\]]*\] /u, ''));
            },
          },
        );
        if (OUT !== undefined) {
          process.stdout.write(`${[`${language} ${aspect}`, ...log].join('\n')}\n`);
        }
        // "Glyph ... not found, selecting one more font" is libass using a fallback, which is fine.
        expect(log.filter((line) => /failed to find any fallback/iu.test(line))).toEqual([]);
        expect(run.exitCode).toBe(0);
        await keep(image, `golden-${language}-${aspect.toLowerCase()}.png`);
      }
    },
    120_000,
  );
});
