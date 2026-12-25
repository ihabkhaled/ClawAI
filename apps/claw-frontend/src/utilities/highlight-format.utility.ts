import type { HighlightErrorCode } from '@claw/shared-types';
import { Locale as SharedLocale } from '@claw/shared-types';

import { FEATURE_ERROR_MESSAGE_KEYS } from '@/constants/feature-access.constants';
import {
  HIGHLIGHT_ERROR_MESSAGES,
  HIGHLIGHT_SHARED_ERROR_MESSAGE_KEYS,
} from '@/constants/highlight-error.constants';
import { HIGHLIGHT_UPLOAD_PLATFORM } from '@/constants/highlight-upload.constants';
import { HIGHLIGHT_MODEL_KEY_PREFIX } from '@/constants/highlight.constants';
import { LIVE_PLATFORM_NAMES } from '@/constants/live.constants';
import { PLATFORM_MODEL_ERROR_MESSAGE_KEYS } from '@/constants/platform-model.constants';
import {
  type HighlightEnumSection,
  HighlightErrorMessage,
  type HighlightPublishBlocker,
} from '@/enums/highlight.enum';
import type { TranslateFunction } from '@/types';

/**
 * The dictionary key of one wire enum value. `HighlightsLocaleTranslation` types every section as a
 * `Record` over its enum, so each key exists in each locale.
 */
export function highlightEnumKey(section: HighlightEnumSection, value: string): string {
  return ['highlights', section, value].join('.');
}

/** A job's platform as people read it: the brand name, or the upload label for a file. */
export function highlightPlatformName(platform: string, t: TranslateFunction): string {
  if (platform === HIGHLIGHT_UPLOAD_PLATFORM) {
    return t('highlights.upload.platformName');
  }
  const names = new Map<string, string>(Object.entries(LIVE_PLATFORM_NAMES));
  return names.get(platform) ?? platform;
}

/** A model's name as people read it: without the `models/` prefix its catalog key carries. */
export function highlightModelName(model: string): string {
  const name = model.startsWith(HIGHLIGHT_MODEL_KEY_PREFIX)
    ? model.slice(HIGHLIGHT_MODEL_KEY_PREFIX.length)
    : model;
  return name === '' ? model : name;
}

/** The sentence that explains one upload blocker (`highlights.publish.*`). */
export function highlightBlockerKey(blocker: HighlightPublishBlocker): string {
  return ['highlights', 'publish', blocker].join('.');
}

export function highlightErrorMessageKey(code: string | null | undefined): string {
  const refusal =
    FEATURE_ERROR_MESSAGE_KEYS.get(code ?? '') ??
    PLATFORM_MODEL_ERROR_MESSAGE_KEYS.get(code ?? '') ??
    HIGHLIGHT_SHARED_ERROR_MESSAGE_KEYS.get(code ?? '');
  if (refusal !== undefined) {
    return refusal;
  }
  const message =
    code !== null && code !== undefined && Object.hasOwn(HIGHLIGHT_ERROR_MESSAGES, code)
      ? HIGHLIGHT_ERROR_MESSAGES[code as HighlightErrorCode]
      : HighlightErrorMessage.UNKNOWN;
  return ['highlights', 'errors', message].join('.');
}

/** The translated reason of a failed request. The server's message text is never shown. */
export function highlightRequestErrorMessage(
  error: unknown,
  t: TranslateFunction,
  fallbackKey: string,
): string {
  const code = highlightErrorCodeOf(error);
  const isKnown =
    code !== null &&
    (FEATURE_ERROR_MESSAGE_KEYS.has(code) ||
      HIGHLIGHT_SHARED_ERROR_MESSAGE_KEYS.has(code) ||
      Object.hasOwn(HIGHLIGHT_ERROR_MESSAGES, code));
  if (!isKnown) {
    return t(fallbackKey);
  }
  return t(highlightErrorMessageKey(code));
}

export function highlightErrorCodeOf(error: unknown): string | null {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return null;
  }
  return typeof error.code === 'string' ? error.code : null;
}

/** `m:ss`, or `h:mm:ss` from one hour. */
export function formatHighlightTime(milliseconds: number): string {
  const total = Math.max(0, Math.floor(milliseconds / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, '0');
  return hours > 0
    ? `${String(hours)}:${String(minutes).padStart(2, '0')}:${seconds}`
    : `${String(minutes)}:${seconds}`;
}

/** A token count as people read it: grouped for the language, a whole number. */
export function formatHighlightTokens(tokens: number, locale: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(tokens);
}

export function formatHighlightDate(value: string, locale: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

/** The shared-types locale with the same code; English when the code is unknown. */
export function toHighlightLocale(value: string): SharedLocale {
  return Object.values(SharedLocale).find((locale) => locale === value) ?? SharedLocale.EN;
}

/** The language's own name, e.g. "العربية" for `ar`. */
export function highlightLanguageName(code: string): string {
  try {
    return new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
}
