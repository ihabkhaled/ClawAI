import {
  AUDIO_RATE,
  CAPTION_FILE,
  DUCK_ATTACK_MS,
  DUCK_RELEASE_MS,
  DUCK_THRESHOLD,
  LOUDNESS_RANGE,
  LOUDNESS_TRUE_PEAK,
  STEREO,
} from './assemble.constants';
import type { AudioGraphInput, FinalGraphInput, PartGraphInput } from './assemble.types';
import { secondsArg } from './assemble-plan.utility';
import {
  chained,
  clearFilters,
  squareFilters,
  toneFilters,
} from '../video/utilities/video-filter.utility';

function fadeOut(kind: 'fade' | 'afade', seconds: number, fadeSec: number): string[] {
  return fadeSec <= 0
    ? []
    : [`${kind}=t=out:st=${secondsArg(seconds - fadeSec)}:d=${secondsArg(fadeSec)}`];
}

function fades(kind: 'fade' | 'afade', seconds: number, fadeSec: number): string[] {
  const dip = fadeSec > 0 ? [`${kind}=t=in:st=0:d=${secondsArg(fadeSec)}`] : [];
  return [...dip, ...fadeOut(kind, seconds, fadeSec)];
}

/**
 * One clip as one picture size, one frame rate and one sound format: cut to the shape (never
 * stretched, never barred), HDR brought back to ordinary colours, a dip at both ends. A clip
 * without sound, or whose sound is not wanted, gets silence of its length, so the clips after it
 * keep their sound in place.
 */
export function partGraph(input: PartGraphInput): string {
  const { frame, fps, seconds, fadeSec, clip } = input;
  const box = `${String(frame.width)}:${String(frame.height)}`;
  const length = secondsArg(seconds);
  const picture = [
    ...clearFilters(clip.source),
    ...squareFilters(clip.source),
    `scale=${box}:force_original_aspect_ratio=increase:force_divisible_by=2`,
    `crop=${box}`,
    ...toneFilters(clip.source),
    'setsar=1',
    `fps=${String(fps)}`,
    `trim=duration=${length}`,
    'setpts=PTS-STARTPTS',
    ...fades('fade', seconds, fadeSec),
    'format=yuv420p',
  ];
  const isHeard = clip.keepSound && clip.source.audioCodec !== null;
  const from = isHeard ? `[0:a:0]${STEREO},apad,` : `anullsrc=r=${String(AUDIO_RATE)}:cl=stereo,`;
  const sound = [
    `${from}atrim=duration=${length}`,
    'asetpts=PTS-STARTPTS',
    ...fades('afade', seconds, fadeSec),
  ];
  return `[0:V:0]${chained(picture)}[v];${sound.join(',')}[a]`;
}

/** What the sound of one part is made of: the music, the clip sound, and the voice over them. */
export function audioGraph(input: AudioGraphInput): string {
  const { voiceInput, musicInput, hasClipSound, totalSec, fadeSec } = input;
  const total = secondsArg(totalSec);
  const fit = `atrim=duration=${total},asetpts=PTS-STARTPTS`;
  const chains: string[] = [];
  const bed: string[] = hasClipSound ? ['[ac]'] : [];
  if (musicInput !== null) {
    const level = (input.musicPercent / 100).toFixed(2);
    chains.push(`[${String(musicInput)}:a:0]${STEREO},${fit},volume=${level}[mu]`);
    bed.push('[mu]');
  }
  const isHeard = bed.length > 0 || voiceInput !== null;
  let mixed = '[ac]';
  if (bed.length > 1) {
    chains.push(`${bed.join('')}amix=inputs=${String(bed.length)}:normalize=0:duration=first[bed]`);
    mixed = '[bed]';
  } else if (bed.length === 1) {
    mixed = bed[0] ?? mixed;
  }
  if (voiceInput !== null) {
    chains.push(`[${String(voiceInput)}:a:0]${STEREO},apad,${fit}[vo]`);
    if (bed.length === 0) {
      mixed = '[vo]';
    } else {
      const duck = [
        `threshold=${DUCK_THRESHOLD}`,
        `ratio=${String(input.duckRatio)}`,
        `attack=${String(DUCK_ATTACK_MS)}`,
        `release=${String(DUCK_RELEASE_MS)}`,
      ].join(':');
      chains.push(
        '[vo]asplit=2[vs][vm]',
        `${mixed}[vs]sidechaincompress=${duck}[ducked]`,
        '[ducked][vm]amix=inputs=2:normalize=0:duration=longest[mix]',
      );
      mixed = '[mix]';
    }
  }
  if (!hasClipSound && mixed !== '[ac]') {
    chains.push('[ac]anullsink');
  }
  const loudness = isHeard
    ? `loudnorm=I=-${String(input.loudnessLufs)}:TP=${LOUDNESS_TRUE_PEAK}:LRA=${LOUDNESS_RANGE},`
    : '';
  const finish = [`${loudness}${STEREO}`, fit, ...fadeOut('afade', totalSec, fadeSec)];
  chains.push(`${mixed}${finish.join(',')}[a]`);
  return chains.join(';');
}

/** The joined picture with the captions burned in, and the sound of `audioGraph`. */
export function finalGraph(input: FinalGraphInput): string {
  const pairs = Array.from(
    { length: input.partCount },
    (_, index) => `[${String(index)}:v:0][${String(index)}:a:0]`,
  ).join('');
  const captions = input.hasCaptions ? `ass=filename=${CAPTION_FILE}:shaping=complex,` : '';
  return [
    `${pairs}concat=n=${String(input.partCount)}:v=1:a=1[vc][ac]`,
    `[vc]${captions}format=yuv420p[v]`,
    audioGraph(input),
  ].join(';');
}
