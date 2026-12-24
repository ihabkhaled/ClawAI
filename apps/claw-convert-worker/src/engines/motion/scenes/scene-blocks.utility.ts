import { LINE_HEIGHT_BODY, LINE_HEIGHT_HEADING, MIN_TEXT_UNITS } from './scene.constants';
import type { DrawContext, FlowBlock, SceneInput, SceneTexts } from './scene.types';
import { cleanText } from './scene-text.utility';

export function textsOf(scene: SceneInput): SceneTexts {
  return { heading: cleanText(scene.heading), body: cleanText(scene.body) };
}

export function headingBlock(
  ctx: DrawContext,
  text: string,
  maxUnits: number,
  fill = ctx.palette.text,
): FlowBlock {
  return {
    id: 'heading',
    text,
    maxSize: maxUnits * ctx.frame.unit,
    minSize: MIN_TEXT_UNITS * ctx.frame.unit,
    weight: ctx.palette.headingWeight,
    mono: ctx.palette.mono,
    fill,
    maxShare: 0.5,
    lineHeight: LINE_HEIGHT_HEADING,
  };
}

export function bodyBlock(
  ctx: DrawContext,
  text: string,
  maxUnits: number,
  options: { fill?: string; gap?: number; maxShare?: number } = {},
): FlowBlock {
  const { unit } = ctx.frame;
  return {
    id: 'body',
    text,
    maxSize: maxUnits * unit,
    minSize: MIN_TEXT_UNITS * unit,
    weight: ctx.palette.bodyWeight,
    fill: options.fill ?? ctx.palette.muted,
    maxShare: options.maxShare ?? 0.7,
    lineHeight: LINE_HEIGHT_BODY,
    gap: options.gap ?? 2.4 * unit,
  };
}
