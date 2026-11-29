import { HighlightAspect, HighlightRenditionAspect, Locale } from '@claw/shared-types';

import { HighlightRenderLayout } from '../enums/highlight-render-layout.enum';
import { highlightJobAspects } from '../utilities/highlight-render-aspect.utility';
import {
  highlightAssDocument,
  highlightCaptionFont,
} from '../utilities/highlight-caption-ass.utility';
import {
  highlightCaptionCues,
  highlightClipPhrases,
} from '../utilities/highlight-caption-timing.utility';
import {
  highlightCaptionLineLimit,
  highlightGraphemes,
  wrapHighlightCaption,
} from '../utilities/highlight-caption-wrap.utility';
import {
  highlightLoudnessArgs,
  highlightThumbnailArgs,
  highlightVideoArgs,
} from '../utilities/highlight-ffmpeg-args.utility';
import {
  highlightAudioGraph,
  highlightFilterPath,
  highlightVideoGraph,
} from '../utilities/highlight-ffmpeg-filter.utility';
import {
  highlightCutRange,
  highlightRenderFps,
  highlightRenderGeometry,
  highlightRenderTimeoutMs,
} from '../utilities/highlight-render-geometry.utility';
import { HIGHLIGHT_CAPTION_SAMPLES } from './support/highlight-caption-samples';

const PORTRAIT = HighlightRenditionAspect.PORTRAIT;
const LANDSCAPE = HighlightRenditionAspect.LANDSCAPE;
const RTL_MARK = '\u200F';

function geometry(width: number, height: number, aspect = PORTRAIT, maxOutputHeight = 1080) {
  return highlightRenderGeometry({
    sourceWidth: width,
    sourceHeight: height,
    sourceFps: 30,
    aspect,
    maxOutputHeight,
  });
}

describe('render geometry', () => {
  it('picks the size from the source and the plan', () => {
    expect(geometry(1920, 1080)).toMatchObject({ width: 1080, height: 1920 });
    expect(geometry(1920, 1080, PORTRAIT, 720)).toMatchObject({ width: 720, height: 1280 });
    expect(geometry(1280, 720, LANDSCAPE)).toMatchObject({ width: 1280, height: 720 });
    expect(
      highlightRenderGeometry({
        sourceWidth: null,
        sourceHeight: null,
        sourceFps: null,
        aspect: LANDSCAPE,
        maxOutputHeight: 1080,
      }),
    ).toMatchObject({ width: 1280, height: 720, fps: 30, layout: HighlightRenderLayout.FIT_BLUR });
  });

  it('passes a matching shape through and puts any other over a blurred fill', () => {
    expect(geometry(1920, 1080, LANDSCAPE).layout).toBe(HighlightRenderLayout.PASSTHROUGH);
    expect(geometry(1080, 1920).layout).toBe(HighlightRenderLayout.PASSTHROUGH);
    expect(geometry(1920, 1080).layout).toBe(HighlightRenderLayout.FIT_BLUR);
    expect(geometry(1080, 1920, LANDSCAPE).layout).toBe(HighlightRenderLayout.FIT_BLUR);
  });

  it.each([
    [23.976, 24],
    [25, 25],
    [29.97, 30],
    [50, 25],
    [59.94, 30],
    [120, 30],
    [12, 24],
    [Number.NaN, 30],
  ])('turns %d frames a second into %d', (source, expected) => {
    expect(highlightRenderFps(source)).toBe(expected);
  });

  it('refuses a range that cannot be rendered and cuts a small overrun', () => {
    expect(highlightCutRange(1000, 31_000, 600_000)).toEqual({ startMs: 1000, durationMs: 30_000 });
    expect(highlightCutRange(570_000, 601_000, 600_000)).toEqual({
      startMs: 570_000,
      durationMs: 30_000,
    });
    expect(highlightCutRange(0, 300_000, 600_000)).toBeNull();
    expect(highlightCutRange(590_000, 620_000, 600_000)).toBeNull();
    expect(highlightCutRange(-1, 30_000, 600_000)).toBeNull();
    expect(highlightCutRange(30_000, 30_000, 600_000)).toBeNull();
    expect(highlightCutRange(0.5, 30_000, 600_000)).toBeNull();
  });

  it('bounds the encode time', () => {
    expect(highlightRenderTimeoutMs(5000)).toBe(180_000);
    expect(highlightRenderTimeoutMs(60_000)).toBe(600_000);
    expect(highlightRenderTimeoutMs(181_000)).toBe(1_800_000);
  });

  it('gives BOTH two files, portrait first', () => {
    expect(highlightJobAspects(HighlightAspect.BOTH)).toEqual([PORTRAIT, LANDSCAPE]);
    expect(highlightJobAspects(HighlightAspect.LANDSCAPE)).toEqual([LANDSCAPE]);
  });
});

describe('ffmpeg graphs and arguments', () => {
  const base = {
    sourcePath: '/data/work/j/source.mkv',
    cut: { startMs: 61_500, durationMs: 45_000 },
    threads: 2,
  };

  it('builds the blurred-fill graph from numbers only', () => {
    expect(highlightVideoGraph(geometry(1920, 1080), '/data/work/j/captions.ass')).toBe(
      '[0:v:0]fps=30,scale=trunc(iw*sar/2)*2:ih,setsar=1,split=2[bg][fg];' +
        '[bg]scale=270:480:force_original_aspect_ratio=increase,crop=270:480,boxblur=8:2,scale=1080:1920,setsar=1[back];' +
        '[fg]scale=1080:1920:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1[front];' +
        '[back][front]overlay=(W-w)/2:(H-h)/2,format=yuv420p,' +
        'ass=filename=/data/work/j/captions.ass:shaping=complex[v]',
    );
  });

  it('escapes only a Windows drive letter', () => {
    expect(highlightFilterPath('C:\\temp\\x\\captions.ass')).toBe(
      String.raw`C\\:/temp/x/captions.ass`,
    );
  });

  it('levels the sound with the measured values', () => {
    expect(
      highlightAudioGraph({
        integrated: -23.456,
        truePeak: -3,
        range: 4,
        threshold: -33,
        offset: 0.1,
      }),
    ).toBe(
      '[0:a:0]loudnorm=I=-14:TP=-1.5:LRA=11:measured_I=-23.46:measured_TP=-3.00:measured_LRA=4.00:measured_thresh=-33.00:offset=0.10:linear=true,aresample=48000[a]',
    );
    expect(highlightAudioGraph(null)).toBe('[0:a:0]aresample=48000[a]');
  });

  it('cuts before the input, writes an MP4 part file and adds silence when there is no sound', () => {
    const args = highlightVideoArgs({
      ...base,
      outputPath: '/data/work/j/video.mp4.part-3',
      geometry: geometry(1920, 1080),
      hasAudio: false,
      loudness: null,
      assPath: null,
    });
    const first = args.indexOf('-i');
    expect(args.slice(first - 4, first)).toEqual(['-ss', '61.500', '-t', '45.000']);
    expect(args).toContain('anullsrc=channel_layout=stereo:sample_rate=48000');
    expect(args.slice(-3)).toEqual(['-f', 'mp4', '/data/work/j/video.mp4.part-3']);
    expect(args[args.indexOf('-progress') + 1]).toBe('pipe:2');
    expect(args).toEqual(expect.arrayContaining(['-map_metadata', '-sn', '-dn', '+faststart']));
  });

  it('guards the input of the loudness pass and the thumbnail too', () => {
    for (const args of [
      highlightLoudnessArgs(base),
      highlightThumbnailArgs({
        ...base,
        outputPath: '/data/t.jpg.part-1',
        geometry: geometry(1920, 1080),
        quality: 3,
      }),
    ]) {
      const before = args.slice(0, args.indexOf('-i'));
      expect(before).toEqual(
        expect.arrayContaining(['-protocol_whitelist', 'file', '-format_whitelist', '-nostdin']),
      );
    }
  });

  it('never burns captions into the thumbnail', () => {
    const args = highlightThumbnailArgs({
      ...base,
      outputPath: '/data/t.jpg.part-1',
      geometry: geometry(1920, 1080),
      quality: 3,
    });
    const graph = args[args.indexOf('-filter_complex') + 1];
    expect(graph).toContain('fps=24000/45000,thumbnail=n=24');
    expect(graph).not.toContain('ass=');
  });
});

describe('captions in the 13 languages', () => {
  it('has a sample for every locale', () => {
    expect(Object.keys(HIGHLIGHT_CAPTION_SAMPLES).sort()).toEqual(Object.values(Locale).sort());
  });

  it.each(Object.entries(HIGHLIGHT_CAPTION_SAMPLES))(
    'wraps %s inside its limit without losing a character',
    (language, sample) => {
      for (const aspect of [PORTRAIT, LANDSCAPE]) {
        const limit = highlightCaptionLineLimit(language, aspect);
        const lines = wrapHighlightCaption(sample, language, limit);
        for (const line of lines)
          expect(highlightGraphemes(line).length).toBeLessThanOrEqual(limit);
        expect(lines.join('').replaceAll(' ', '')).toBe(sample.replaceAll(' ', ''));
      }
    },
  );

  it.each([
    ['en', 'Noto Sans'],
    ['ru', 'Noto Sans'],
    ['ar', 'Noto Sans Arabic'],
    ['fa', 'Noto Sans Arabic'],
    ['hi', 'Noto Sans Devanagari'],
    ['th', 'Noto Sans Thai'],
    ['ja', 'Noto Sans CJK JP'],
    ['zh', 'Noto Sans CJK SC'],
    ['sw', 'Noto Sans'],
    ['__proto__', 'Noto Sans'],
  ])('names the font of %s', (language, font) => {
    expect(highlightCaptionFont(language)).toBe(font);
  });

  it.each(['ar', 'fa', 'he', 'ur'])(
    'starts every %s line with a right-to-left mark',
    (language) => {
      const document = highlightAssDocument({
        cues: [{ startMs: 0, endMs: 1000, lines: ['PlayerOne فاز', 'مرة أخرى'] }],
        language,
        aspect: PORTRAIT,
        frame: { width: 1080, height: 1920 },
      });
      expect(document).toContain(`,,${RTL_MARK}PlayerOne فاز\\N${RTL_MARK}مرة أخرى`);
      expect(document).toMatch(/Style: Caption,.*,-1\n/u);
    },
  );

  it('writes a left-to-right language with no mark and the safe margins of its shape', () => {
    const document = highlightAssDocument({
      cues: [{ startMs: 61_234, endMs: 3_725_005, lines: ['hello'] }],
      language: 'en',
      aspect: PORTRAIT,
      frame: { width: 1080, height: 1920 },
    });
    expect(document).not.toContain(RTL_MARK);
    expect(document).toContain('PlayResX: 1080\nPlayResY: 1920\nWrapStyle: 2');
    expect(document).toContain('Style: Caption,Noto Sans,60,');
    expect(document).toContain(',3,0,2,65,130,422,1\n');
    expect(document).toContain('Dialogue: 0,0:01:01.23,1:02:05.01,Caption,,0,0,0,,hello');
  });

  it('times phrases from the clip start, without overlap', () => {
    const phrases = highlightClipPhrases(
      [
        { startMs: 14_000, endMs: 18_000, text: 'second', language: 'en' },
        { startMs: 8000, endMs: 15_000, text: 'first', language: 'en' },
        { startMs: 39_950, endMs: 41_000, text: 'too short', language: 'en' },
        { startMs: 50_000, endMs: 51_000, text: 'outside', language: 'en' },
      ],
      { startMs: 10_000, durationMs: 30_000 },
    );
    expect(phrases.map(({ startMs, endMs, text }) => [startMs, endMs, text])).toEqual([
      [0, 4000, 'first'],
      [4000, 8000, 'second'],
    ]);
  });

  it('splits a long phrase into two-line cues that share its time', () => {
    const cues = highlightCaptionCues(
      [{ startMs: 1000, endMs: 9000, text: 'word '.repeat(40).trim() }],
      'en',
      PORTRAIT,
    );
    expect(cues.length).toBeGreaterThan(2);
    for (const cue of cues) expect(cue.lines.length).toBeLessThanOrEqual(2);
    expect(cues[0]?.startMs).toBe(1000);
    expect(cues.at(-1)?.endMs).toBe(9000);
    for (const [index, cue] of cues.entries()) {
      if (index > 0) expect(cue.startMs).toBe(cues[index - 1]?.endMs);
    }
  });
});
