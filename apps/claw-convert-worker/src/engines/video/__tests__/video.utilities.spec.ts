import { videoEngineSettings } from '@claw/shared-convert';
import { FileFormat, FileOpType, FileResizeFit } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { parseCues, shiftCues, writeSrt, writeVtt } from '../utilities/subtitle.utility';
import { audioFilters, resizeFilter, videoFilters } from '../utilities/video-filter.utility';
import { canvasOf } from '../utilities/video-join.utility';
import { VIDEO_SETTING_TRANSLATIONS } from '../video-translations';
import type { VideoSource } from '../types/video.types';

describe('subtitles', () => {
  it('reads SRT and VTT in any script and drops markup', () => {
    const cues = parseCues(
      'WEBVTT\n\n00:01.000 --> 00:02.500 align:start\n{\\an8}<i>你好</i>\n\n00:00:03,000 --> 00:00:04,000\nصغرها\n',
      10,
    );
    expect(cues.map((cue) => cue.text)).toEqual(['你好', 'صغرها']);
    expect(writeSrt(cues)).toContain('00:00:01,000 --> 00:00:02,500');
    expect(writeVtt(cues).startsWith('WEBVTT')).toBe(true);
  });

  it('ignores junk, backwards times and hostile long lines quickly', () => {
    const hostile = `${'<'.repeat(200_000)}\n${'0'.repeat(200_000)} --> ${':'.repeat(200_000)}`;
    expect(parseCues(hostile, 10)).toEqual([]);
    expect(parseCues('00:00:05,000 --> 00:00:01,000\nx', 10)).toEqual([]);
    expect(parseCues('ffmpeg -i x', 10)).toEqual([]);
  });

  it('leaves no arrow in cue text, however many dashes lead it', () => {
    const cues = parseCues('1\n00:00:01,000 --> 00:00:02,000\na --> b ---> c ------> d\n', 10);
    expect(cues[0]?.text).toBe('a -> b -> c -> d');
    expect(cues[0]?.text).not.toContain('-->');
  });

  it('keeps a word that only looks like markup, through both formats', () => {
    const cues = parseCues('1\n00:00:01,000 --> 00:00:02,000\nI <3 you & <b>me</b> &lt;\n', 10);
    expect(cues[0]?.text).toBe('I <3 you & me &lt;');
    expect(writeVtt(cues)).toContain('I &lt;3 you &amp; me &amp;lt;');
    expect(parseCues(writeVtt(cues), 10)).toEqual(cues);
  });

  it('stops one cue past the cap and shifts into a trimmed part', () => {
    const block = '00:00:01,000 --> 00:00:09,000\na\n\n';
    expect(parseCues(block.repeat(50), 3)).toHaveLength(4);
    expect(shiftCues([{ startMs: 1000, endMs: 9000, text: 'a' }], 2000, 4000)).toEqual([
      { startMs: 0, endMs: 2000, text: 'a' },
    ]);
    expect(shiftCues([{ startMs: 1000, endMs: 2021, text: 'a' }], 2000, 4000)).toEqual([]);
    expect(shiftCues([{ startMs: 2100, endMs: 2150, text: 'a' }], 2000, 4000)).toHaveLength(1);
  });
});

const plain = { width: 640, height: 360, stretched: false, hdr: false, clear: false };

describe('filters', () => {
  it('always ends with a cap that never scales up', () => {
    expect(videoFilters({}, plain, 720)[0]).toContain('min(iw,1280)');
  });

  it('pads to an asked vertical shape instead of cropping it', () => {
    const resize = {
      type: FileOpType.RESIZE,
      width: 405,
      height: 720,
      fit: FileResizeFit.CONTAIN,
    } as const;
    expect(resizeFilter(resize, 720, plain)).toContain('pad=404:720');
  });

  it('refuses an asked size above the cap', () => {
    expect(() => resizeFilter({ type: FileOpType.RESIZE, height: 2160 }, 720, plain)).toThrow();
  });

  it('chains atempo for very slow speeds', () => {
    const speed = { type: FileOpType.SPEED, factor: 0.25 } as const;
    expect(audioFilters({ speed }, FileFormat.MP4)).toEqual(['atempo=0.5', 'atempo=0.5']);
  });

  it('shapes the joined canvas from the first clip, within the cap', () => {
    const clip = { width: 1080, height: 1920 } as VideoSource;
    expect(canvasOf(clip, 720)).toEqual([720, 1280]);
  });
});

describe('settings', () => {
  it('has admin text in 13 locales for every setting', () => {
    const keys = Object.values(videoEngineSettings.settings).map((setting) => setting.key);
    expect(new Set(Object.keys(VIDEO_SETTING_TRANSLATIONS))).toEqual(new Set(keys));
    for (const texts of Object.values(VIDEO_SETTING_TRANSLATIONS)) {
      expect(Object.values(texts).filter(Boolean)).toHaveLength(13);
    }
  });
});
