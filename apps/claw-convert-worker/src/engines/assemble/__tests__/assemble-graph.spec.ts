import { FileFormat } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import type { AudioGraphInput, PlannedClip } from '../assemble.types';
import { finalGraph, partGraph } from '../assemble-graph.utility';
import { fadeOf, frameOf, secondsArg } from '../assemble-plan.utility';

const audio: AudioGraphInput = {
  hasClipSound: true,
  voiceInput: null,
  musicInput: null,
  totalSec: 12,
  fadeSec: 0.5,
  musicPercent: 30,
  duckRatio: 8,
  loudnessLufs: 16,
};

function clip(audioCodec: string | null, keepSound: boolean): PlannedClip {
  return {
    assetId: 'a',
    keepSound,
    startSec: 0,
    seconds: 4,
    source: {
      path: '/x.mp4',
      format: FileFormat.MP4,
      bytes: 1,
      inputIndex: 0,
      durationSec: 4,
      width: 1920,
      height: 1080,
      videoCodec: 'h264',
      audioCodec,
      subtitleCodecs: [],
      extraStreams: false,
      stretched: false,
      turned: false,
      hdr: false,
      clear: false,
      pictureTimes: [0],
      pictureEndSec: 4,
    } as PlannedClip['source'],
  };
}

/** Every label that is not an input stream is made once and used once; `v` and `a` leave for the maps. */
function unbalanced(graph: string): string[] {
  const counts = new Map<string, number>();
  for (const [, label] of graph.matchAll(/\[(\w+)\]/gu)) {
    counts.set(label ?? '', (counts.get(label ?? '') ?? 0) + 1);
  }
  return [...counts].flatMap(([label, count]) =>
    count === (['v', 'a'].includes(label) ? 1 : 2) ? [] : [`${label}:${String(count)}`],
  );
}

describe('frameOf', () => {
  it.each([
    ['16:9', 720, { width: 1280, height: 720 }],
    ['16:9', 480, { width: 854, height: 480 }],
    ['9:16', 1080, { width: 1080, height: 1920 }],
    ['1:1', 720, { width: 720, height: 720 }],
  ] as const)('%s at %i', (shape, height, frame) => {
    expect(frameOf(shape, height)).toEqual(frame);
  });
});

describe('fades', () => {
  it('never take more than half a clip', () => {
    expect(fadeOf(1000, 4)).toBe(1);
    expect(fadeOf(1000, 1)).toBe(0.5);
    expect(secondsArg(0.5)).toBe('0.500');
  });
});

describe('partGraph', () => {
  const frame = { width: 1280, height: 720 };

  it('cuts to the shape, never stretches, and dips at both ends', () => {
    const graph = partGraph({ frame, fps: 30, seconds: 4, fadeSec: 0.5, clip: clip('aac', true) });
    expect(graph).toContain('scale=1280:720:force_original_aspect_ratio=increase');
    expect(graph).toContain('crop=1280:720');
    expect(graph).toContain('fps=30');
    expect(graph).toContain('fade=t=in:st=0:d=0.500');
    expect(graph).toContain('fade=t=out:st=3.500:d=0.500');
    expect(graph).toContain('[0:a:0]');
    expect(unbalanced(graph.replace('[0:V:0]', ''))).toEqual([]);
  });

  it('gives silence of the clip length to a clip with no sound or whose sound is not wanted', () => {
    for (const made of [clip(null, true), clip('aac', false)]) {
      const graph = partGraph({ frame, fps: 24, seconds: 4, fadeSec: 0, clip: made });
      expect(graph).toContain('anullsrc=r=48000:cl=stereo,atrim=duration=4.000');
      expect(graph).not.toContain('[0:a:0]');
      expect(graph).not.toContain('fade');
    }
  });
});

describe('the final graph', () => {
  const cases: [string, Partial<AudioGraphInput>][] = [
    ['clip sound only', {}],
    ['no sound at all', { hasClipSound: false }],
    ['voice only', { hasClipSound: false, voiceInput: 3 }],
    ['music only', { hasClipSound: false, musicInput: 3 }],
    ['clip sound and music', { musicInput: 3 }],
    ['clip sound and voice', { voiceInput: 3 }],
    ['voice and music', { hasClipSound: false, voiceInput: 3, musicInput: 4 }],
    ['everything', { voiceInput: 3, musicInput: 4 }],
  ];

  it.each(cases)('%s leaves no label dangling or used twice', (_name, change) => {
    const graph = finalGraph({ ...audio, ...change, partCount: 3, hasCaptions: true });
    expect(unbalanced(graph)).toEqual([]);
  });

  it('lowers the music and the clip sound under the voice, then evens the loudness', () => {
    const graph = finalGraph({
      ...audio,
      voiceInput: 3,
      musicInput: 4,
      partCount: 3,
      hasCaptions: false,
    });
    expect(graph).toContain('sidechaincompress=threshold=0.05:ratio=8');
    expect(graph).toContain('volume=0.30');
    expect(graph).toContain('loudnorm=I=-16:TP=-1.5:LRA=11');
    expect(graph).not.toContain('ass=');
  });

  it('burns the captions from the file beside the job, with complex text shaping', () => {
    const graph = finalGraph({ ...audio, partCount: 2, hasCaptions: true });
    expect(graph).toContain('ass=filename=captions.ass:shaping=complex');
    expect(graph).toContain('concat=n=2:v=1:a=1[vc][ac]');
  });

  it('does not even out the loudness of silence', () => {
    const graph = finalGraph({ ...audio, hasClipSound: false, partCount: 1, hasCaptions: false });
    expect(graph).not.toContain('loudnorm');
  });
});
