import { ART_DRAWINGS } from './art-drawings.constants';
import {
  ART_ASPECT,
  ART_GAP_UNITS,
  ART_MATCHERS,
  ART_NAMES,
  ART_SPACE,
  MOTE_COUNT,
  MOTE_SECONDS,
  SENSITIVE_MATCHER,
} from './art.constants';
import { ArtMotion, ArtName } from './scene.enums';
import type {
  ArtPart,
  ArtPiece,
  Box,
  Frame,
  SceneContext,
  SceneInput,
  ScenePalette,
} from './scene.types';
import { circle, fmt, svgDocument } from './scene-layout.utility';
import { cleanText } from './scene-text.utility';

function wordsOf(scene: SceneInput): readonly (readonly [string, number])[] {
  // A model's `items` is read defensively: it may not be a list at all.
  const items = Array.isArray(scene.items)
    ? scene.items.map((item) => cleanText(item)).join(' \n ')
    : '';
  return [
    [cleanText(scene.heading), ART_SPACE.headingWeight],
    [`${cleanText(scene.body)} \n ${items}`, 1],
  ];
}

function scoresOf(scenes: readonly SceneInput[]): Map<ArtName, number> {
  const scores = new Map<ArtName, number>();
  for (const [text, weight] of scenes.flatMap((scene) => wordsOf(scene))) {
    const lower = text.toLocaleLowerCase();
    for (const [name, matcher] of ART_MATCHERS) {
      if (matcher.test(lower)) {
        scores.set(name, (scores.get(name) ?? 0) + weight);
      }
    }
  }
  return scores;
}

function strongest(scores: ReadonlyMap<ArtName, number>): ArtName | undefined {
  let best: ArtName | undefined;
  let top = 0;
  for (const [name] of ART_MATCHERS) {
    const score = scores.get(name) ?? 0;
    if (score > top) {
      best = name;
      top = score;
    }
  }
  return best;
}

function isSensitive(scene: SceneInput): boolean {
  return wordsOf(scene).some(([text]) => SENSITIVE_MATCHER.test(text.toLocaleLowerCase()));
}

/** What the whole video is about, from its words; nothing when any scene touches a sensitive subject. */
export function subjectOf(scenes: readonly SceneInput[]): ArtName | undefined {
  return scenes.some((scene) => isSensitive(scene)) ? undefined : strongest(scoresOf(scenes));
}

/** The scene's named illustration, else the one its words call for, else the video's subject. */
export function artOf(scene: SceneInput, subject: ArtName | undefined): ArtName | undefined {
  if (isSensitive(scene)) {
    return undefined;
  }
  if (typeof scene.icon === 'string' && ART_NAMES.has(scene.icon)) {
    return scene.icon as ArtName;
  }
  const own = strongest(scoresOf([scene]));
  // "Stages of growth" in a video about seeds is a plant growing, not a chart.
  return own === ArtName.GROWTH && subject === ArtName.PLANT ? subject : (own ?? subject);
}

/** Where the illustration goes and what is left for the words: beside them in a wide frame, above them else. */
export function splitForArt(frame: Frame, rtl: boolean): { art: Box; safe: Box } {
  const { safe, unit } = frame;
  const gap = ART_GAP_UNITS * unit;
  const even = (value: number): number => Math.floor(value / 2) * 2;
  if (frame.width > frame.height * ART_SPACE.wideRatio) {
    const side = even(Math.min(safe.height, safe.width * ART_SPACE.wideShare * ART_ASPECT));
    const x = even(rtl ? safe.x : safe.x + safe.width - side);
    const rest = safe.width - side - gap;
    return {
      art: { x, y: even(safe.y + (safe.height - side) / 2), width: side, height: side },
      safe: { ...safe, x: rtl ? safe.x + side + gap : safe.x, width: rest },
    };
  }
  const tall = frame.height > frame.width * ART_SPACE.wideRatio;
  const side = even(
    Math.min(safe.width, safe.height * (tall ? ART_SPACE.tallShare : ART_SPACE.squareShare)),
  );
  return {
    art: { x: even(safe.x + (safe.width - side) / 2), y: even(safe.y), width: side, height: side },
    safe: { ...safe, y: safe.y + side + gap, height: safe.height - side - gap },
  };
}

function evenUp(value: number): number {
  return Math.max(2, Math.ceil(value / 2) * 2);
}

/** One piece as a drawing of its own size; a scrolling strip is drawn longer by one repeat. */
function partOf(piece: ArtPiece, area: Box): ArtPart {
  const scale = area.width / ART_SPACE.units;
  const [x, y, width, height] = piece.box;
  const amount = piece.amount ?? 0;
  const scroll =
    piece.motion === ArtMotion.FALL ||
    piece.motion === ArtMotion.RISE ||
    piece.motion === ArtMotion.FLOW;
  const sideways = piece.motion === ArtMotion.FLOW;
  // The strip length is a whole even number of pixels, and the drawing is scaled to match it exactly.
  const tilePx = scroll ? evenUp(amount * scale) : 0;
  const tile = scroll ? tilePx / scale : 0;
  const size = { width: evenUp(width * scale), height: evenUp(height * scale) };
  const canvas = {
    width: size.width + (sideways ? tilePx : 0),
    height: size.height + (scroll && !sideways ? tilePx : 0),
  };
  const viewY = piece.motion === ArtMotion.FALL ? y - tile : y;
  const copies = scroll && !sideways ? [-tile, 0, tile] : [0];
  const body = copies
    .map((offset) => `<g transform="translate(0 ${fmt(offset)})">${piece.body}</g>`)
    .join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${String(canvas.width)}" height="${String(canvas.height)}" viewBox="${fmt(x)} ${fmt(viewY)} ${fmt(canvas.width / scale)} ${fmt(canvas.height / scale)}" preserveAspectRatio="none">${body}</svg>`;
  const pixels =
    piece.motion === ArtMotion.BOB || piece.motion === ArtMotion.DRIFT ? amount * scale : amount;
  return {
    svg,
    box: { x: area.x + Math.round(x * scale), y: area.y + Math.round(y * scale), ...size },
    motion: piece.motion,
    amount: scroll ? tilePx : pixels,
    periodSec: piece.periodSec ?? 1,
    phase: piece.phase ?? 0,
  };
}

/** The sky card with what never moves, then the moving pieces over it. */
export function artParts(name: ArtName, area: Box, radiusUnits: number, unit: number): ArtPart[] {
  const drawing = ART_DRAWINGS.get(name);
  if (drawing === undefined) {
    return [];
  }
  const radius = (Math.max(radiusUnits, 1) * unit * 2.2 * ART_SPACE.units) / area.width;
  const [top, bottom] = drawing.sky;
  // Round on top only: water and roads that scroll along the bottom edge stay square with it.
  const window = `<clipPath id="card"><path d="M0 400V${fmt(radius)}Q0 0 ${fmt(radius)} 0H${fmt(400 - radius)}Q400 0 400 ${fmt(radius)}V400Z"/></clipPath>`;
  const card: ArtPart = {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${String(area.width)}" height="${String(area.height)}" viewBox="0 0 400 400"><defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient>${window}</defs><g clip-path="url(#card)"><rect width="400" height="400" fill="url(#sky)"/>${drawing.ground}</g></svg>`,
    box: area,
    motion: ArtMotion.STILL,
    amount: 0,
    periodSec: 1,
    phase: 0,
  };
  return [card, ...drawing.pieces.map((piece) => partOf(piece, area))];
}

/** Soft specks that rise slowly behind everything, so no scene is ever a frozen page. */
export function moteParts(frame: Frame, palette: ScenePalette, context: SceneContext): ArtPart {
  const { width, unit } = frame;
  const height = evenUp(frame.height - Math.max(0, context.bottomReserve ?? 0));
  const colours = palette.series;
  const specks = Array.from({ length: MOTE_COUNT }, (_unused, index) => {
    const x = ((index * 0.618) % 1) * width;
    const y = ((index * 0.377 + 0.05) % 1) * height;
    const radius = unit * (0.8 + ((index * 7) % 5) * 0.55);
    const fill = colours.at(index % colours.length) ?? palette.accent;
    return [0, height]
      .map((offset) => circle(x, y + offset, radius, fill, 'fill-opacity="0.16"'))
      .join('');
  }).join('');
  return {
    svg: svgDocument({ width, height: height * 2 }, specks),
    box: { x: 0, y: 0, width, height },
    motion: ArtMotion.RISE,
    amount: height,
    periodSec: MOTE_SECONDS,
    phase: 0,
  };
}
