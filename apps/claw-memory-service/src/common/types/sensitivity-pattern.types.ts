import type { TextSpanFinder } from './text-span.types';

export type SensitivityPattern = {
  name: string;
  /**
   * Every occurrence is masked, not only the first: a RegExp must carry the `g` flag. A finder
   * replaces a regex that can only scan the shape in quadratic time (the JWT, 2026-11-29).
   */
  pattern: RegExp | TextSpanFinder;
  /** Second-stage check for patterns that also match ordinary prose. */
  accept?: (match: string) => boolean;
};

export type MaskSecretsResult = {
  /** Same length as the input; only matched spans are starred out. */
  masked: string;
  /** Names of the patterns that fired, in pattern order. */
  matched: string[];
};
