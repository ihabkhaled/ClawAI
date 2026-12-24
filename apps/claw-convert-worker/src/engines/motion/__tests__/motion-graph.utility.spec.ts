import { MotionMove } from '@claw/shared-convert';
import { describe, expect, it } from 'vitest';

import {
  inputPlan,
  joinGraph,
  pickTransition,
  sceneGraph,
  sceneInputArgs,
  sceneOutputArgs,
} from '../motion-graph.utility';
import type { MovingItem, SceneGraphRequest } from '../motion.types';

const base: SceneGraphRequest = {
  size: { width: 1280, height: 720 },
  fps: 30,
  frames: 90,
  move: MotionMove.None,
  source: 'layers',
  items: [],
  hasTop: false,
};

const picture: MovingItem = {
  video: false,
  zoom: true,
  fit: 'cover',
  box: { x: 100, y: 50, width: 400, height: 300 },
  masked: false,
};

describe('sceneGraph', () => {
  it('holds one still picture for the whole scene', () => {
    const graph = sceneGraph(base);
    expect(graph).toContain(
      '[0:v]loop=loop=89:size=1:start=0,setpts=N/(30*TB),fps=30,settb=AVTB,format=yuv420p,setsar=1[a0]',
    );
    expect(graph.endsWith('[v]')).toBe(true);
  });

  it.each([
    [MotionMove.Fade, 'fade'],
    [MotionMove.Slide, 'slideleft'],
    [MotionMove.Zoom, 'zoomin'],
    [MotionMove.Wipe, 'wipeleft'],
  ])('comes in with %s as the %s transition from black on the first scene', (move, transition) => {
    const graph = sceneGraph({ ...base, move });
    expect(graph).toContain(`xfade=transition=${transition}:duration=0.600:offset=0[v]`);
    expect(graph).toContain('color=c=black:s=1280x720:r=30:d=0.600');
  });

  it('never makes a movement longer than a third of the scene', () => {
    expect(sceneGraph({ ...base, move: MotionMove.Fade, frames: 15 })).toContain('duration=0.167');
  });

  it('grows a slow-zoom picture inside its box and lays it over the base', () => {
    const graph = sceneGraph({ ...base, items: [picture] });
    expect(graph).toContain(
      "scale=w='trunc(400*(1+0.040000*t)/2)*2':h='trunc(300*(1+0.040000*t)/2)*2':eval=frame",
    );
    expect(graph).toContain('crop=400:300');
    expect(graph).toContain('[a0][i0]overlay=100:50:eof_action=repeat:format=auto[a1]');
  });

  it('cuts the corners of a moving picture with a mask and puts the words on top', () => {
    const graph = sceneGraph({ ...base, items: [{ ...picture, masked: true }], hasTop: true });
    expect(graph).toContain(
      '[2:v]loop=loop=89:size=1:start=0,setpts=N/(30*TB),fps=30,settb=AVTB,format=gray[k0]',
    );
    expect(graph).toContain('[i0][k0]alphamerge[m0]');
    expect(graph).toContain(
      '[3:v]loop=loop=89:size=1:start=0,setpts=N/(30*TB),fps=30,settb=AVTB,format=yuva420p[top]',
    );
    expect(graph).toContain('[a1][top]overlay=0:0:eof_action=repeat:format=auto[a2]');
  });

  it('fits a clip into its box', () => {
    const graph = sceneGraph({
      ...base,
      items: [{ ...picture, video: true, zoom: false, fit: 'contain' }],
    });
    expect(graph).toContain(
      'scale=400:300:force_original_aspect_ratio=decrease,pad=400:300:(ow-iw)/2:(oh-ih)/2:color=black',
    );
    const cover = sceneGraph({ ...base, items: [{ ...picture, video: true }] });
    expect(cover).toContain('scale=400:300:force_original_aspect_ratio=increase,crop=400:300');
  });

  it('holds the last animated frame to the end of the scene', () => {
    expect(sceneGraph({ ...base, source: 'frames' })).toContain(
      'fps=30,tpad=stop_mode=clone:stop_duration=3.000000,trim=duration=3.000000',
    );
  });

  it('writes no sound, no tags and exactly the frames asked for', () => {
    const args = sceneOutputArgs(base, '/work/scene-0.mp4');
    expect(args).toEqual(expect.arrayContaining(['-an', '-map_metadata', '-1', '-frames:v', '90']));
    expect(args.at(-1)).toBe('file:/work/scene-0.mp4');
  });
});

describe('pickTransition', () => {
  it('varies with the scene number inside one movement and cycles', () => {
    const names = [0, 1, 2, 3].map((scene) => pickTransition(MotionMove.Slide, scene, false));
    expect(new Set(names).size).toBeGreaterThan(2);
    expect(pickTransition(MotionMove.Slide, 4, false)).toBe(names[0]);
  });

  it('mirrors the sideways ones in right-to-left and leaves the others', () => {
    expect(pickTransition(MotionMove.Slide, 0, true)).toBe('slideright');
    expect(pickTransition(MotionMove.Wipe, 0, true)).toBe('wiperight');
    expect(pickTransition(MotionMove.Slide, 1, true)).toBe('slideup');
  });

  it('has none for a scene that comes in without a movement', () => {
    expect(pickTransition(MotionMove.None, 0, false)).toBeUndefined();
  });
});

describe('entrances and drift', () => {
  const enters = [
    { x: 80, y: 120, delaySec: 0.25, enterSec: 0.45, slidePx: 30 },
    { x: 80, y: 220, delaySec: 0.37, enterSec: 0.45, slidePx: 30 },
  ];

  it('fades each piece in and lets it rise with an ease-out curve', () => {
    const graph = sceneGraph({ ...base, enters });
    expect(graph).toContain('fade=t=in:st=0.250:d=0.450:alpha=1');
    expect(graph).toContain("y='120+30*pow(1-clip((t-0.250)/0.450,0,1),3)'");
    expect(graph).toContain('overlay=x=80:');
    expect(graph.indexOf('[e0]')).toBeLessThan(graph.indexOf('[e1]'));
  });

  it('drifts the soft light across the extra size it was drawn with, the other way in right-to-left', () => {
    const left = sceneGraph({ ...base, ambient: true });
    expect(left).toContain("x='-(overlay_w-main_w)*t/3.000'");
    const right = sceneGraph({ ...base, ambient: true, rtl: true });
    expect(right).toContain("x='-(overlay_w-main_w)*(1-t/3.000)'");
  });

  it('fades the caption in when asked to', () => {
    const graph = sceneGraph({ ...base, hasTop: true, topDelaySec: 0.35 });
    expect(graph).toContain('fade=t=in:st=0.350:d=0.400:alpha=1');
  });
});

describe('inputPlan', () => {
  it('numbers the base, each item with its mask, then the top', () => {
    expect(
      inputPlan([picture, { ...picture, masked: true }, { ...picture, video: true }], true),
    ).toEqual({
      ambient: null,
      items: [
        { input: 1, mask: null },
        { input: 2, mask: 3 },
        { input: 4, mask: null },
      ],
      enters: [],
      art: [],
      top: 5,
      count: 6,
    });
  });

  it('puts the drifting light after the base and the entering pieces before the caption', () => {
    expect(inputPlan([picture], true, true, 2)).toEqual({
      ambient: 1,
      items: [{ input: 2, mask: null }],
      enters: [3, 4],
      art: [],
      top: 5,
      count: 6,
    });
  });

  it('gives only the base when nothing moves', () => {
    expect(inputPlan([], false)).toEqual({
      ambient: null,
      items: [],
      enters: [],
      art: [],
      top: null,
      count: 1,
    });
  });
});

describe('sceneInputArgs', () => {
  it('reads the base from standard input or a file, and every other input only as a local file', () => {
    const piped = sceneInputArgs(
      { ...base, source: 'frames' },
      { base: null, items: [], top: null },
    );
    expect(piped).toEqual(
      expect.arrayContaining(['-protocol_whitelist', 'file,pipe', '-i', 'pipe:0']),
    );
    const files = sceneInputArgs(
      { ...base, items: [picture], hasTop: true },
      { base: '/w/b.png', items: [{ path: '/w/i.png', seconds: 3, mask: null }], top: '/w/t.png' },
    );
    expect(files.filter((arg) => arg === '-i')).toHaveLength(3);
    expect(files).toEqual(
      expect.arrayContaining(['file:/w/b.png', 'file:/w/i.png', 'file:/w/t.png']),
    );
  });
});

describe('joinGraph', () => {
  const join = {
    clips: 3,
    fps: 30,
    lengthSec: 12,
    voiceIndex: null,
    musicIndex: null,
    musicPercent: 18,
  };

  it('joins silent clips without any sound graph', () => {
    expect(joinGraph(join)).toBe('[0:v:0][1:v:0][2:v:0]concat=n=3:v=1:a=0[v]');
  });

  it('brings the voice to the video length and one loudness', () => {
    const graph = joinGraph({ ...join, voiceIndex: 3 });
    expect(graph).toContain(
      '[3:a:0]aresample=48000,aformat=channel_layouts=stereo,apad,atrim=duration=12.000000',
    );
    expect(graph).toContain('[va]loudnorm=I=-16:TP=-1.5:LRA=11[a]');
  });

  it('lowers the music, fades it out and mixes it under the voice', () => {
    const graph = joinGraph({ ...join, voiceIndex: 3, musicIndex: 4 });
    expect(graph).toContain('volume=0.180');
    expect(graph).toContain('afade=t=out:st=11.000:d=1.000');
    expect(graph).toContain('[va][ma]amix=inputs=2:duration=first:normalize=0,loudnorm');
  });
});

describe('the moving decoration', () => {
  const piece = {
    box: { x: 100, y: 60, width: 200, height: 120 },
    amount: 40,
    periodSec: 2,
    phase: 0,
  };

  it('scrolls a strip inside its own box and keeps it over the pictures and under the words', () => {
    const graph = sceneGraph({
      size: { width: 1280, height: 720 },
      fps: 30,
      frames: 90,
      move: MotionMove.None,
      source: 'layers',
      items: [],
      hasTop: false,
      art: [{ ...piece, motion: 'fall' }],
      enters: [{ x: 0, y: 0, delaySec: 0, enterSec: 1, slidePx: 0, slideXPx: -30 }],
    });
    expect(graph).toContain("crop=200:120:x='0':y='40-trunc(mod((t/2.000+0.000),1)*40/2)*2'");
    expect(graph.indexOf('[r0]overlay=x=100:y=60')).toBeGreaterThan(0);
    expect(graph.indexOf('[a0][r0]')).toBeLessThan(graph.indexOf('[g0][e0]'));
    expect(graph).toContain("overlay=x='0+-30*pow(");
  });

  it('turns, bobs and pulses over the frames of a counting scene too', () => {
    const graph = sceneGraph({
      size: { width: 1280, height: 720 },
      fps: 30,
      frames: 90,
      move: MotionMove.None,
      source: 'frames',
      items: [],
      hasTop: false,
      art: [
        { ...piece, motion: 'spin' },
        { ...piece, motion: 'bob' },
        { ...piece, motion: 'pulse', amount: 0.1 },
      ],
    });
    expect(graph).toContain('[1:v]');
    expect(graph).toContain('rotate=a=');
    expect(graph).toContain("y='60+40.00*sin(");
    expect(graph).toContain("x='200.0-overlay_w/2'");
  });
});
