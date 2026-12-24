/* oxlint-disable security/detect-object-injection -- the id is one of the closed style ids */
import { MOTION_STYLE_IDS } from '@claw/shared-convert';

import { getStyle, HeadingCase, type MotionStyleId } from '../styles';
import { SceneDecor } from './scene.enums';
import type { ScenePalette, SceneStyleId } from './scene.types';

/** What only the drawer decides: the decoration of a style and how round its cards are, in units. */
const DRAWER_LOOK: Readonly<Record<SceneStyleId, { decor: SceneDecor; radius: number }>> = {
  clean: { decor: SceneDecor.CORNER_BAR, radius: 2 },
  bold: { decor: SceneDecor.SLAB, radius: 0.6 },
  night: { decor: SceneDecor.GLOW, radius: 2.4 },
  paper: { decor: SceneDecor.RULE_FRAME, radius: 0.8 },
  neon: { decor: SceneDecor.GRID_GLOW, radius: 1.4 },
  story: { decor: SceneDecor.LETTERBOX, radius: 1.6 },
};

/**
 * One table of looks: colours, weights, serif and capitals come from the style table (`../styles`, contrast
 * checked there); only the decoration and the card radius are the drawer's own.
 */
function paletteOf(id: SceneStyleId): ScenePalette {
  const style = getStyle(id as MotionStyleId);
  const { colours, fonts } = style;
  return {
    ...DRAWER_LOOK[id],
    serif: fonts.heading[0]?.includes('Serif') ?? false,
    backgroundFrom: colours.background,
    backgroundTo: colours.backgroundEnd,
    surface: colours.surface,
    text: colours.text,
    muted: colours.textMuted,
    accent: colours.accent,
    accentText: colours.accentText,
    series: colours.chart,
    headingWeight: fonts.headingWeight,
    bodyWeight: fonts.bodyWeight,
    upperHeadings: fonts.headingCase === HeadingCase.UPPER,
    mono: fonts.heading[0]?.includes('Mono') ?? false,
  };
}

export const SCENE_PALETTES: ReadonlyMap<SceneStyleId, ScenePalette> = new Map(
  MOTION_STYLE_IDS.map((id) => [id, paletteOf(id)] as const),
);

export const DEFAULT_STYLE: SceneStyleId = 'clean';
