import {
  RESEARCH_GENERIC_WARNING_KEY,
  RESEARCH_RAW_WARNING_PATTERNS,
} from '@/constants/research-warning.constants';

/** A stored research warning or error as shown: raw server text becomes one translated sentence. */
export function researchWarningText(stored: string, t: (key: string) => string): string {
  return RESEARCH_RAW_WARNING_PATTERNS.some((pattern) => pattern.test(stored))
    ? t(RESEARCH_GENERIC_WARNING_KEY)
    : stored;
}
