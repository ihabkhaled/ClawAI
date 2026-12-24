/* oxlint-disable security/detect-object-injection -- the id is one of the closed style ids */
import { MOTION_STYLE_IDS, MOTION_STYLES } from './styles.constants';
import type { MotionStyleId } from './styles.enums';
import type { MotionStyle } from './styles.types';

export function isMotionStyleId(value: string): value is MotionStyleId {
  return MOTION_STYLE_IDS.some((id) => id === value);
}

export function getStyle(id: MotionStyleId): MotionStyle {
  return MOTION_STYLES[id];
}

export function parseStyleId(value: string): MotionStyleId | undefined {
  return isMotionStyleId(value) ? value : undefined;
}

function channel(hex: string, from: number): number {
  const value = Number.parseInt(hex.slice(from, from + 2), 16) / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  return 0.2126 * channel(hex, 1) + 0.7152 * channel(hex, 3) + 0.0722 * channel(hex, 5);
}

/** WCAG 2.x contrast ratio of two `#RRGGBB` colours, 1 to 21. */
export function contrastRatio(first: string, second: string): number {
  const a = luminance(first);
  const b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** A CSS or SVG font-family value for a stack; names with spaces are quoted. */
export function fontFamilyValue(stack: readonly string[]): string {
  return stack.map((name) => `'${name}'`).join(', ');
}

export function scaledPx(ratio: number, frameHeight: number): number {
  return Math.round(ratio * frameHeight);
}
