/* oxlint-disable security/detect-object-injection -- indexes are positions inside lists this file sized itself; keys come from closed tables */
import type { MotionMove } from '@claw/shared-convert';

import { MEDIA_DECODERS, MEDIA_PROTOCOLS } from '../../core/constants/media.constants';
import { ffmpegInput } from '../../core/media/ffmpeg.utility';
import {
  AMBIENT_OVERSCAN,
  ART_FADE,
  AUDIO_KBPS,
  AUDIO_RATE,
  ENTER,
  FINAL_CRF,
  HEX_COLOUR,
  KEN_BURNS_GAIN,
  LOUDNESS,
  MIRRORED_TRANSITIONS,
  MOTION_THREADS,
  MOVE_SEC,
  MOVE_TRANSITIONS,
  MUSIC_FADE_SEC,
  PERCENT,
  SCENE_CRF,
} from './motion.constants';
import type {
  EnterItem,
  JoinGraphRequest,
  MovingArt,
  MovingItem,
  SceneFiles,
  SceneGraphRequest,
  SceneInputPlan,
} from './motion.types';

function num(value: number, digits = 6): string {
  return value.toFixed(digits);
}

function normalise(fps: number): string {
  return `fps=${String(fps)},settb=AVTB,format=yuv420p,setsar=1`;
}

export function inputPlan(
  items: readonly MovingItem[],
  hasTop: boolean,
  ambient = false,
  enterCount = 0,
  artCount = 0,
): SceneInputPlan {
  let count = 1;
  const ambientInput = ambient ? count : null;
  count += ambient ? 1 : 0;
  const planned = items.map((item) => {
    const input = count;
    count += 1;
    const mask = item.masked ? count : null;
    count += item.masked ? 1 : 0;
    return { input, mask };
  });
  const enters = Array.from({ length: enterCount }, (_unused, index) => count + index);
  count += enterCount;
  const art = Array.from({ length: artCount }, (_unused, index) => count + index);
  count += artCount;
  const top = hasTop ? count : null;
  return {
    ambient: ambientInput,
    items: planned,
    enters,
    art,
    top,
    count: count + (hasTop ? 1 : 0),
  };
}

function held(request: SceneGraphRequest): string[] {
  const { fps, frames } = request;
  return [`loop=loop=${String(frames - 1)}:size=1:start=0`, `setpts=N/(${String(fps)}*TB)`];
}

function framesHead(request: SceneGraphRequest): string[] {
  const { fps, frames } = request;
  const seconds = num(frames / fps);
  return [
    `fps=${String(fps)}`,
    `tpad=stop_mode=clone:stop_duration=${seconds}`,
    `trim=duration=${seconds}`,
    'setpts=PTS-STARTPTS',
    normalise(fps),
  ];
}

function clipChain(item: MovingItem, request: SceneGraphRequest): string[] {
  const { fps, frames } = request;
  const { width, height } = item.box;
  const wide = String(width);
  const high = String(height);
  const seconds = num(frames / fps);
  const fitting =
    item.fit === 'cover'
      ? [`scale=${wide}:${high}:force_original_aspect_ratio=increase`, `crop=${wide}:${high}`]
      : [
          `scale=${wide}:${high}:force_original_aspect_ratio=decrease`,
          `pad=${wide}:${high}:(ow-iw)/2:(oh-ih)/2:color=black`,
        ];
  return [
    ...fitting,
    `fps=${String(fps)}`,
    `tpad=stop_mode=clone:stop_duration=${seconds}`,
    `trim=duration=${seconds}`,
    'setpts=PTS-STARTPTS',
    normalise(fps),
  ];
}

/** A picture that grows slowly inside its box: scaled up with the clock, then cut back to the box. */
function zoomChain(item: MovingItem, request: SceneGraphRequest): string[] {
  const { fps, frames } = request;
  const gain = num(KEN_BURNS_GAIN / (frames / fps));
  const grown = (side: number): string => `trunc(${String(side)}*(1+${gain}*t)/2)*2`;
  return [
    ...held(request),
    `scale=w='${grown(item.box.width)}':h='${grown(item.box.height)}':eval=frame`,
    `crop=${String(item.box.width)}:${String(item.box.height)}`,
    normalise(fps),
  ];
}

/** The soft light over the background: drawn a little larger, then drifted across the difference over the scene. */
function ambientParts(
  request: SceneGraphRequest,
  input: number,
  last: string,
): { parts: string[]; last: string } {
  const { fps, frames } = request;
  const seconds = num(frames / fps, 3);
  const grown = (side: string): string => `trunc(${side}*${String(AMBIENT_OVERSCAN)}/2)*2`;
  const chain = [
    ...held(request),
    `scale=w='${grown('iw')}':h='${grown('ih')}'`,
    `fps=${String(fps)}`,
    'settb=AVTB',
    'format=rgba',
  ];
  const travel = request.rtl === true ? `(1-t/${seconds})` : `t/${seconds}`;
  const x = `-(overlay_w-main_w)*${travel}`;
  const y = `-(overlay_h-main_h)*t/${seconds}*0.6`;
  return {
    parts: [
      `[${String(input)}:v]${chain.join(',')}[amb]`,
      `[${last}][amb]overlay=x='${x}':y='${y}':eof_action=repeat:format=auto[amb2]`,
    ],
    last: 'amb2',
  };
}

/** One piece of the drawing coming in: it fades up and rises into place with an ease-out curve. */
function enterParts(
  request: SceneGraphRequest,
  input: number,
  index: number,
  item: EnterItem,
  last: string,
): { parts: string[]; last: string } {
  const { fps } = request;
  const start = num(item.delaySec, 3);
  const length = num(item.enterSec, 3);
  const chain = [
    'format=yuva420p',
    ...held(request),
    `fps=${String(fps)}`,
    'settb=AVTB',
    `fade=t=in:st=${start}:d=${length}:alpha=1`,
  ];
  const eased = `pow(1-clip((t-${start})/${length},0,1),3)`;
  const rise = `${String(Math.round(item.y))}+${String(Math.round(item.slidePx))}*${eased}`;
  const side =
    item.slideXPx === undefined || item.slideXPx === 0
      ? String(Math.round(item.x))
      : `'${String(Math.round(item.x))}+${String(Math.round(item.slideXPx))}*${eased}'`;
  const next = `n${String(index)}`;
  return {
    parts: [
      `[${String(input)}:v]${chain.join(',')}[e${String(index)}]`,
      `[${last}][e${String(index)}]overlay=x=${side}:y='${rise}':eof_action=repeat:format=auto[${next}]`,
    ],
    last: next,
  };
}

/** The filter steps that move one piece inside its own box, and where the overlay puts it. */
function artMotion(piece: MovingArt): { filters: string[]; x: string; y: string } {
  const { box, motion, amount, periodSec, phase } = piece;
  const turn = `(t/${num(periodSec, 3)}+${num(phase, 3)})`;
  const wave = `sin(2*PI*${turn})`;
  const x = String(Math.round(box.x));
  const y = String(Math.round(box.y));
  const still = { filters: [], x, y };
  const scrolled = `trunc(mod(${turn},1)*${String(amount)}/2)*2`;
  const crop = (left: string, top: string): string =>
    `crop=${String(box.width)}:${String(box.height)}:x='${left}':y='${top}'`;
  switch (motion) {
    case 'bob': {
      return { filters: [], x, y: `'${y}+${num(amount, 2)}*${wave}'` };
    }
    case 'drift': {
      return { filters: [], x: `'${x}+${num(amount, 2)}*${wave}'`, y };
    }
    case 'spin': {
      // A negative period turns the other way.
      return { filters: [`rotate=a='2*PI*${turn}':c=none`], x, y };
    }
    case 'sway': {
      return { filters: [`rotate=a='${num(amount, 4)}*${wave}':c=none`], x, y };
    }
    case 'pulse': {
      const grown = (side: number): string =>
        `trunc(${String(side)}*(1+${num(amount, 3)}*${wave})/2)*2`;
      return {
        filters: [`scale=w='${grown(box.width)}':h='${grown(box.height)}':eval=frame`],
        x: `'${num(box.x + box.width / 2, 1)}-overlay_w/2'`,
        y: `'${num(box.y + box.height / 2, 1)}-overlay_h/2'`,
      };
    }
    case 'fall': {
      return { filters: [crop('0', `${String(amount)}-${scrolled}`)], x, y };
    }
    case 'rise': {
      return { filters: [crop('0', scrolled)], x, y };
    }
    case 'flow': {
      return { filters: [crop(scrolled, '0')], x, y };
    }
    default: {
      return still;
    }
  }
}

/** The specks and the illustration: they fade in once and then move for the whole scene. */
function artParts(
  request: SceneGraphRequest,
  inputs: readonly number[],
  from: string,
): { parts: string[]; last: string } {
  const { fps } = request;
  const parts: string[] = [];
  let last = from;
  for (const [index, piece] of (request.art ?? []).entries()) {
    const input = inputs[index];
    if (input === undefined) {
      continue;
    }
    const moved = artMotion(piece);
    // The colour conversion comes before the loop, so it is done once and not for every frame.
    const chain = [
      'format=yuva420p',
      ...held(request),
      `fps=${String(fps)}`,
      'settb=AVTB',
      ...moved.filters,
      `fade=t=in:st=${num(ART_FADE.delaySec, 3)}:d=${num(ART_FADE.lengthSec, 3)}:alpha=1`,
    ];
    const next = `g${String(index)}`;
    parts.push(`[${String(input)}:v]${chain.join(',')}[r${String(index)}]`);
    parts.push(
      `[${last}][r${String(index)}]overlay=x=${moved.x}:y=${moved.y}:eof_action=repeat:format=auto[${next}]`,
    );
    last = next;
  }
  return { parts, last };
}

function layersParts(request: SceneGraphRequest): { parts: string[]; last: string } {
  const { fps } = request;
  const enters = request.enters ?? [];
  const plan = inputPlan(
    request.items,
    request.hasTop,
    request.ambient === true,
    enters.length,
    request.art?.length ?? 0,
  );
  const parts = [`[0:v]${[...held(request), normalise(fps)].join(',')}[a0]`];
  let last = 'a0';
  if (plan.ambient !== null) {
    const drifting = ambientParts(request, plan.ambient, last);
    parts.push(...drifting.parts);
    last = drifting.last;
  }
  for (const [index, item] of request.items.entries()) {
    const planned = plan.items[index];
    if (planned === undefined) {
      continue;
    }
    const chain = item.video ? clipChain(item, request) : zoomChain(item, request);
    parts.push(`[${String(planned.input)}:v]${chain.join(',')}[i${String(index)}]`);
    let moving = `i${String(index)}`;
    if (planned.mask !== null) {
      const mask = [...held(request), `fps=${String(fps)}`, 'settb=AVTB', 'format=gray'];
      parts.push(`[${String(planned.mask)}:v]${mask.join(',')}[k${String(index)}]`);
      parts.push(`[${moving}][k${String(index)}]alphamerge[m${String(index)}]`);
      moving = `m${String(index)}`;
    }
    const next = `a${String(index + 1)}`;
    const at = `${String(Math.round(item.box.x))}:${String(Math.round(item.box.y))}`;
    parts.push(`[${last}][${moving}]overlay=${at}:eof_action=repeat:format=auto[${next}]`);
    last = next;
  }
  const decorated = artParts(request, plan.art, last);
  parts.push(...decorated.parts);
  last = decorated.last;
  for (const [index, item] of enters.entries()) {
    const input = plan.enters[index];
    if (input !== undefined) {
      const entering = enterParts(request, input, index, item, last);
      parts.push(...entering.parts);
      last = entering.last;
    }
  }
  if (plan.top !== null) {
    const fadeIn =
      request.topDelaySec === undefined || request.topDelaySec === null
        ? []
        : [`fade=t=in:st=${num(request.topDelaySec, 3)}:d=${num(ENTER.captionFadeSec, 3)}:alpha=1`];
    const top = [
      ...held(request),
      `fps=${String(fps)}`,
      'settb=AVTB',
      'format=yuva420p',
      ...fadeIn,
    ];
    parts.push(`[${String(plan.top)}:v]${top.join(',')}[top]`);
    parts.push(
      `[${last}][top]overlay=0:0:eof_action=repeat:format=auto[a${String(request.items.length + 1)}]`,
    );
    last = `a${String(request.items.length + 1)}`;
  }
  return { parts, last };
}

/** The `xfade` name for a scene: its movement's variant by scene number, mirrored in right-to-left. */
export function pickTransition(
  move: MotionMove,
  variant: number,
  rtl: boolean,
): string | undefined {
  const names = MOVE_TRANSITIONS.get(move);
  const name = names?.[Math.abs(variant) % (names.length || 1)];
  return rtl && name !== undefined ? (MIRRORED_TRANSITIONS.get(name) ?? name) : name;
}

/** One scene: the still base, what moves over it, the words on top, and the way it comes in. Numbers and our own words only. */
export function sceneGraph(request: SceneGraphRequest): string {
  const { size, fps, frames, move } = request;
  let parts: string[];
  let last: string;
  if (request.source === 'frames') {
    const plan = inputPlan([], false, false, 0, request.art?.length ?? 0);
    const decorated = artParts(request, plan.art, 'a0');
    parts = [`[0:v]${framesHead(request).join(',')}[a0]`, ...decorated.parts];
    last = decorated.last;
  } else {
    ({ parts, last } = layersParts(request));
  }
  const transition = pickTransition(move, request.variant ?? 0, request.rtl === true);
  if (transition === undefined) {
    parts.push(`[${last}]${normalise(fps)}[v]`);
    return parts.join(';');
  }
  const length = Math.min(MOVE_SEC, frames / fps / 3);
  const from = HEX_COLOUR.test(request.intro ?? '')
    ? `0x${(request.intro ?? '').slice(1)}`
    : 'black';
  const black = `color=c=${from}:s=${String(size.width)}x${String(size.height)}:r=${String(fps)}:d=${num(length, 3)}`;
  parts.push(`${black},${normalise(fps)}[b]`);
  parts.push(`[${last}]${normalise(fps)}[w]`);
  parts.push(`[b][w]xfade=transition=${transition}:duration=${num(length, 3)}:offset=0[v]`);
  return parts.join(';');
}

function pictureFile(fps: number, filePath: string): string[] {
  return frameInput(fps, `file:${filePath}`);
}

export function frameInput(fps: number, source: string): string[] {
  return [
    // One decoder thread: a still picture needs no more, and a scene can have twenty of them.
    ...['-threads', '1', '-protocol_whitelist', MEDIA_PROTOCOLS],
    ...['-codec_whitelist', MEDIA_DECODERS],
    ...['-f', 'png_pipe', '-framerate', String(fps), '-i', source],
  ];
}

export function clipInput(filePath: string, seconds: number): string[] {
  return ['-threads', MOTION_THREADS, '-t', num(seconds), ...ffmpegInput(filePath)];
}

/** The inputs in the order `inputPlan` numbers them. */
export function sceneInputArgs(request: SceneGraphRequest, files: SceneFiles): string[] {
  const { fps } = request;
  return [
    ...frameInput(fps, files.base === null ? 'pipe:0' : `file:${files.base}`),
    ...(files.ambient === undefined || files.ambient === null
      ? []
      : pictureFile(fps, files.ambient)),
    ...files.items.flatMap((item, index) => [
      ...(request.items[index]?.video === true
        ? clipInput(item.path, item.seconds)
        : pictureFile(fps, item.path)),
      ...(item.mask === null ? [] : pictureFile(fps, item.mask)),
    ]),
    ...(files.enters ?? []).flatMap((path) => pictureFile(fps, path)),
    ...(files.art ?? []).flatMap((path) => pictureFile(fps, path)),
    ...(files.top === null ? [] : pictureFile(fps, files.top)),
  ];
}

export function sceneOutputArgs(request: SceneGraphRequest, target: string): string[] {
  return [
    ...['-filter_complex_threads', '1', '-filter_complex', sceneGraph(request), '-map', '[v]'],
    ...['-an', '-sn', '-dn', '-map_metadata', '-1'],
    ...['-c:v', 'libx264', '-preset', 'veryfast', '-crf', SCENE_CRF, '-pix_fmt', 'yuv420p'],
    ...['-r', String(request.fps), '-frames:v', String(request.frames)],
    ...['-threads', MOTION_THREADS, '-f', 'mp4', `file:${target}`],
  ];
}

function soundChain(request: JoinGraphRequest, index: number, music: boolean): string {
  const seconds = num(request.lengthSec);
  const steps = [`aresample=${AUDIO_RATE}`, 'aformat=channel_layouts=stereo'];
  if (music) {
    steps.push(`volume=${num(request.musicPercent / PERCENT, 3)}`);
  }
  steps.push('apad', `atrim=duration=${seconds}`, 'asetpts=PTS-STARTPTS');
  if (music) {
    const fade = Math.min(MUSIC_FADE_SEC, request.lengthSec);
    steps.push(`afade=t=out:st=${num(request.lengthSec - fade, 3)}:d=${num(fade, 3)}`);
  }
  return `[${String(index)}:a:0]${steps.join(',')}[${music ? 'ma' : 'va'}]`;
}

/** Joins the scene clips and lays the voice, then the lowered music, under them. */
export function joinGraph(request: JoinGraphRequest): string {
  const inputs = Array.from({ length: request.clips }, (_, index) => `[${String(index)}:v:0]`);
  const parts = [`${inputs.join('')}concat=n=${String(request.clips)}:v=1:a=0[v]`];
  const { voiceIndex, musicIndex } = request;
  if (voiceIndex !== null) {
    parts.push(soundChain(request, voiceIndex, false));
  }
  if (musicIndex !== null) {
    parts.push(soundChain(request, musicIndex, true));
  }
  if (voiceIndex !== null && musicIndex !== null) {
    parts.push(`[va][ma]amix=inputs=2:duration=first:normalize=0,${LOUDNESS}[a]`);
  } else if (voiceIndex !== null || musicIndex !== null) {
    parts.push(`[${voiceIndex === null ? 'ma' : 'va'}]${LOUDNESS}[a]`);
  }
  return parts.join(';');
}

export function joinArgs(
  clipPaths: readonly string[],
  sounds: readonly string[],
  request: JoinGraphRequest,
  videoKbps: number,
  target: string,
): string[] {
  const hasSound = request.voiceIndex !== null || request.musicIndex !== null;
  const rate = `${String(videoKbps)}k`;
  return [
    ...clipPaths.flatMap((clip) => ['-threads', MOTION_THREADS, ...ffmpegInput(clip)]),
    ...sounds.flatMap((sound) => ['-threads', MOTION_THREADS, ...ffmpegInput(sound)]),
    ...['-filter_complex_threads', '1', '-filter_complex', joinGraph(request), '-map', '[v]'],
    ...(hasSound
      ? ['-map', '[a]', '-c:a', 'aac', '-b:a', `${String(AUDIO_KBPS)}k`, '-ar', AUDIO_RATE]
      : ['-an']),
    ...['-sn', '-dn', '-map_metadata', '-1'],
    ...['-c:v', 'libx264', '-preset', 'veryfast', '-crf', FINAL_CRF, '-maxrate', rate],
    ...['-bufsize', `${String(videoKbps * 2)}k`, '-pix_fmt', 'yuv420p'],
    ...['-r', String(request.fps), '-t', num(request.lengthSec)],
    ...['-movflags', '+faststart', '-threads', MOTION_THREADS, '-f', 'mp4', `file:${target}`],
  ];
}
