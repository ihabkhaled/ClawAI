import {
  COMPOSER_EFFORT_HEADER,
  COMPOSER_EFFORT_OPTIONS,
  COMPOSER_EFFORT_PATH_PREFIX,
} from '@/constants/composer-effort.constants';
import type { ComposerEffort } from '@/enums/composer-effort.enum';
import type { EffortNotice } from '@/types/composer-effort.types';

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
