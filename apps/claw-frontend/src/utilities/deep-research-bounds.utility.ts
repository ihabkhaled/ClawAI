import type { TranslateFunction } from '@/types/i18n.types';

/** True for typed text that is not a whole number inside the bounds. A blank box is not judged here. */
export function isOutOfRange(text: string, [min, max]: readonly [number, number]): boolean {
  const value = Number(text);
  return text.trim() !== '' && (!Number.isInteger(value) || value < min || value > max);
}

export function outOfRangeMessage(
  text: string,
  bounds: readonly [number, number],
  t: TranslateFunction,
): string | undefined {
  const [min, max] = bounds;
  const key = min === max ? 'deepResearch.admin.onlyValue' : 'deepResearch.admin.outOfRange';
  return isOutOfRange(text, bounds) ? t(key, { min, max }) : undefined;
}
