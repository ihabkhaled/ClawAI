import {
  HIGHLIGHT_ISO_DATE_UNIT_SECONDS,
  HIGHLIGHT_ISO_DURATION_MAX_CHARS,
  HIGHLIGHT_ISO_DURATION_MAX_DIGITS,
  HIGHLIGHT_ISO_TIME_UNIT_SECONDS,
} from '../constants/highlight-youtube.constants';

/**
 * A video's length in whole seconds from YouTube's ISO 8601 duration (`PT1H2M3S`), read one character
 * at a time. null for an answer that is missing, malformed or zero (`P0D` is a live stream, which has
 * no length yet).
 */
export function highlightIsoDurationSeconds(value: string | undefined): number | null {
  if (value?.startsWith('P') !== true || value.length > HIGHLIGHT_ISO_DURATION_MAX_CHARS) {
    return null;
  }
  let total = 0;
  let digits = '';
  let inTime = false;
  for (const char of value.slice(1)) {
    if (char >= '0' && char <= '9') {
      digits += char;
      if (digits.length > HIGHLIGHT_ISO_DURATION_MAX_DIGITS) return null;
    } else if (char === 'T' && !inTime && digits === '') {
      inTime = true;
    } else {
      const unit = (inTime ? HIGHLIGHT_ISO_TIME_UNIT_SECONDS : HIGHLIGHT_ISO_DATE_UNIT_SECONDS).get(
        char,
      );
      if (unit === undefined || digits === '') return null;
      total += Number(digits) * unit;
      digits = '';
    }
  }
  return digits === '' && total > 0 ? total : null;
}
