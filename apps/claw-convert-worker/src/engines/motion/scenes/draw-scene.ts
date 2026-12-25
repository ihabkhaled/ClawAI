import { DEFAULT_STYLE, SCENE_PALETTES } from './scene-styles.constants';
import type {
  Box,
  DrawContext,
  KindDrawer,
  SceneContext,
  SceneDrawing,
  SceneInput,
  SceneKind,
  ScenePart,
} from './scene.types';
import { ART_MIN_TEXT_UNITS } from './art.constants';
import { SceneWarning } from './scene.enums';
import { artOf, artParts, moteParts, splitForArt } from './art.utility';
import { ART_KINDS } from './scene.constants';
import { drawAmbient, drawBackground } from './scene-background.utility';
import { detectDigits, localiseScene, textsOfScene } from './scene-digits.utility';
import { frameOf } from './scene-layout.utility';
import { cleanText, isRtlText } from './scene-text.utility';
import { itemTexts } from './scene-values.utility';
import { drawChart } from './draw-chart.scenes';
import { drawClip, drawLogo, drawPicture, drawPictureText } from './draw-pictures.scenes';
import { drawCompare, drawList, drawSteps } from './draw-rows.scenes';
import { drawEnd, drawNumber, drawQuote, drawText, drawTitle } from './draw-words.scenes';

export const KIND_DRAWERS: ReadonlyMap<SceneKind, KindDrawer> = new Map<SceneKind, KindDrawer>([
  ['title', drawTitle],
  ['text', drawText],
  ['picture', drawPicture],
  ['picture-text', drawPictureText],
  ['list', drawList],
  ['quote', drawQuote],
  ['chart', drawChart],
  ['number', drawNumber],
  ['steps', drawSteps],
  ['compare', drawCompare],
  ['logo', drawLogo],
  ['clip', drawClip],
  ['end', drawEnd],
]);

function directionOf(scene: SceneInput, language: string, scratch: Set<SceneWarning>): boolean {
  const first = [
    cleanText(scene.heading),
    cleanText(scene.body),
    ...itemTexts(scene.items, scratch, 1),
  ].find((text) => text !== '');
  return isRtlText(first ?? '', language);
}

/** A style that sets headings in capitals; scripts without case are not changed by it. */
function upperHeading(scene: SceneInput, language: string): SceneInput {
  if (scene.heading === undefined) {
    return scene;
  }
  try {
    return { ...scene, heading: scene.heading.toLocaleUpperCase(language) };
  } catch {
    return { ...scene, heading: scene.heading.toUpperCase() };
  }
}

function isCrowded(ctx: DrawContext): boolean {
  return (
    ctx.warnings.has(SceneWarning.TEXT_CUT) ||
    ctx.warnings.has(SceneWarning.TEXT_SHRUNK) ||
    ctx.smallest.value < ART_MIN_TEXT_UNITS * ctx.frame.unit
  );
}

interface Layout {
  readonly ctx: DrawContext;
  readonly part: ScenePart;
}

function progressOf(raw: number | undefined): number {
  return raw === undefined || !Number.isFinite(raw) ? 1 : Math.min(1, Math.max(0, raw));
}

/**
 * Draws one scene as a background, picture slots and transparent SVG layers. Pure: the same scene and context
 * give the same drawing, and nothing is read from or written to disk. Text is cleaned, wrapped and fitted here;
 * pictures are only named by slot, never referenced from the SVG.
 */
export function drawScene(scene: SceneInput, context: SceneContext): SceneDrawing {
  const palette = SCENE_PALETTES.get(context.style) ?? SCENE_PALETTES.get(DEFAULT_STYLE);
  const drawer = KIND_DRAWERS.get(scene.kind) ?? drawTitle;
  if (!palette) {
    throw new Error('The scene styles are not defined');
  }
  const digits = context.digits ?? detectDigits(textsOfScene(scene), context.language);
  const localised = localiseScene(scene, digits);
  const cased = palette.upperHeadings ? upperHeading(localised, context.language) : localised;
  const frame = frameOf(context);
  const rtl = directionOf(scene, context.language, new Set<SceneWarning>());
  const layout = (safe: Box): Layout => {
    const ctx: DrawContext = {
      frame: { ...frame, safe },
      palette,
      language: context.language,
      shape: context.shape,
      progress: progressOf(context.progress),
      digits,
      rtl,
      warnings: new Set<SceneWarning>(),
      shaped: { value: false },
      smallest: { value: Number.POSITIVE_INFINITY },
    };
    return { ctx, part: drawer(ctx, cased) };
  };
  // The words keep the room beside (or under) the illustration; kinds that hold pictures or data keep it all.
  const picture = context.picture === undefined ? artOf(scene, undefined) : context.picture;
  const art = ART_KINDS.has(scene.kind) ? (picture ?? undefined) : undefined;
  const split = art === undefined ? undefined : splitForArt(frame, rtl);
  const beside = split === undefined ? undefined : layout(split.safe);
  // Words come first: an illustration that would cut them or make them tiny is left out.
  const chosen = beside !== undefined && isCrowded(beside.ctx) ? undefined : beside;
  const { ctx, part } = chosen ?? layout(frame.safe);
  const decoration =
    art === undefined || split === undefined || chosen === undefined
      ? []
      : artParts(art, split.art, palette.radius, frame.unit);
  const calm = part.pictures.length === 0;
  return {
    kind: scene.kind,
    width: frame.width,
    height: frame.height,
    rtl,
    background: drawBackground(ctx),
    ambient: drawAmbient(ctx),
    pictures: part.pictures,
    layers: part.layers,
    art: [...(calm ? [moteParts(frame, palette, context)] : []), ...decoration],
    shapedText: ctx.shaped.value,
    warnings: [...ctx.warnings],
  };
}
