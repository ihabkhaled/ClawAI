import { DEFAULT_STYLE, SCENE_PALETTES } from './scene-styles.constants';
import type {
  DrawContext,
  KindDrawer,
  SceneContext,
  SceneDrawing,
  SceneInput,
  SceneKind,
} from './scene.types';
import type { SceneWarning } from './scene.enums';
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
  const warnings = new Set<SceneWarning>();
  const digits = context.digits ?? detectDigits(textsOfScene(scene), context.language);
  const localised = localiseScene(scene, digits);
  const cased = palette.upperHeadings ? upperHeading(localised, context.language) : localised;
  const ctx: DrawContext = {
    frame: frameOf(context),
    palette,
    language: context.language,
    shape: context.shape,
    progress: progressOf(context.progress),
    digits,
    rtl: directionOf(scene, context.language, new Set<SceneWarning>()),
    warnings,
    shaped: { value: false },
  };
  const part = drawer(ctx, cased);
  return {
    kind: scene.kind,
    width: ctx.frame.width,
    height: ctx.frame.height,
    rtl: ctx.rtl,
    background: drawBackground(ctx),
    ambient: drawAmbient(ctx),
    pictures: part.pictures,
    layers: part.layers,
    shapedText: ctx.shaped.value,
    warnings: [...warnings],
  };
}
