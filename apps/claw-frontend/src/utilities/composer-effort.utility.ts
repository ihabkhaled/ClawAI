import {
  COMPOSER_EFFORT_HEADER,
  COMPOSER_EFFORT_OPTIONS,
  COMPOSER_EFFORT_PATH_PREFIX,
} from '@/constants/composer-effort.constants';
import { ComposerEffort } from '@/enums/composer-effort.enum';
import type { EffortNotice, EffortOptions } from '@/types/composer-effort.types';

/** The header one request carries: nothing until the user picks, and nothing outside the chat routes. */
export function effortHeaderFor(
  url: string,
  effort: ComposerEffort | null,
): Record<string, string> {
  const picked = COMPOSER_EFFORT_OPTIONS.some((option) => option.value === effort);
  return effort !== null && picked && url.startsWith(COMPOSER_EFFORT_PATH_PREFIX)
    ? { [COMPOSER_EFFORT_HEADER]: effort }
    : {};
}

/**
 * The level the menu ticks: the pick when the model takes it, else the lowest level the model takes, which is what
 * the server applies (ADR-358). A pick the model lacks is kept for later. Instant while the levels are unknown.
 */
export function shownEffortOf(
  picked: ComposerEffort | null,
  options: EffortOptions | undefined,
): ComposerEffort {
  if (picked !== null && (options === undefined || options.levels.includes(picked))) {
    return picked;
  }
  return (
    COMPOSER_EFFORT_OPTIONS.find((option) => options?.levels.includes(option.value))?.value ??
    ComposerEffort.INSTANT
  );
}

export function effortLabelKey(value: string): string | undefined {
  return COMPOSER_EFFORT_OPTIONS.find((option) => option.value === value)?.labelKey;
}

export function readEffortNotice(metadata: object | null | undefined): EffortNotice | null {
  const stored = (metadata as Record<string, unknown> | null | undefined)?.['effortNotice'];
  if (typeof stored !== 'object' || stored === null) {
    return null;
  }
  const { requested, applied } = stored as Record<string, unknown>;
  return typeof requested === 'string'
    ? { requested, applied: typeof applied === 'string' ? applied : null }
    : null;
}
