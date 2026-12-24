import {
  FILE_FAILURE_WINDOW,
  FILE_LIMIT_NAME,
  FILE_LIMIT_UNITS,
  FILE_REASON_KEYS,
  FILE_TEMPLATE_FIELD_KEY,
  FILE_UNFILLED_PLACEHOLDER,
} from '@/constants/file-reason.constants';
import type { FileErrorParams } from '@/types/file-card.types';
import type { TranslateFunction } from '@/types/i18n.types';

import { formatFileSizeForLocale } from './file-size-locale.utility';
import { valueOf } from './unknown-record.utility';

/** A sentence with its values, or null when the server left one of them out. */
export function filledText(
  key: string,
  params: FileErrorParams,
  t: TranslateFunction,
): string | null {
  const text = t(key, { ...params });
  return FILE_UNFILLED_PLACEHOLDER.test(text) ? null : text;
}

/** The exact reason beside an error code, or null when it has none the reader can use. */
export function fileReasonText(
  params: FileErrorParams | null | undefined,
  t: TranslateFunction,
): string | null {
  const reason = params?.['reason'] ?? params?.['check'];
  if (params === null || params === undefined || typeof reason !== 'string') {
    return null;
  }
  const key =
    reason === 'unknown_field' && params['fields'] !== undefined
      ? FILE_TEMPLATE_FIELD_KEY
      : FILE_REASON_KEYS.get(reason);
  return key === undefined ? null : filledText(key, params, t);
}

function limitValue(
  value: number | string,
  name: string,
  locale: string | undefined,
  t: TranslateFunction,
): string {
  if (typeof value === 'string') {
    return value;
  }
  if (/bytes$/iu.test(name)) {
    return formatFileSizeForLocale(value, locale);
  }
  const amount = new Intl.NumberFormat(locale).format(value);
  const unit = FILE_LIMIT_UNITS.get(name);
  return unit === undefined ? amount : `${amount} ${t(`chat.fileCard.limitUnits.${unit}`)}`;
}

/** The values of a refused click (`ApiClientError`), in the shape a failed job stores them. */
export function refusalParams(error: unknown): FileErrorParams {
  const values = ['used', 'limit', 'window'].map((key) => [key, valueOf(error, key)] as const);
  return Object.fromEntries(
    values.filter(
      (entry): entry is readonly [string, string | number] =>
        typeof entry[1] === 'number' || typeof entry[1] === 'string',
    ),
  );
}

/** How much of an allowance is used: today's file slots, or the failed jobs an hour may hold. */
export function fileAllowanceText(
  params: FileErrorParams | null | undefined,
  t: TranslateFunction,
): string | null {
  const { used, limit, window } = params ?? {};
  if (used === undefined || limit === undefined) {
    return null;
  }
  return window === FILE_FAILURE_WINDOW
    ? t('chat.fileCard.reasons.tooManyFailures', { limit })
    : t('chat.fileCard.allowanceUsed', { used, limit });
}

/** The smallest size an engine could reach, or null when it did not say. */
export function fileSmallestSizeText(
  params: FileErrorParams | null | undefined,
  locale: string | undefined,
  t: TranslateFunction,
): string | null {
  const smallest = params?.['minBytes'] ?? params?.['got'];
  return typeof smallest === 'number'
    ? t('chat.fileCard.smallestSize', { size: formatFileSizeForLocale(smallest, locale) })
    : null;
}

/**
 * "Over the limit: 500 pages. The limit is 300 pages." A service sends the limit as a number, or as a name with the
 * number in `max`; a name without its number says nothing useful, so it gives null.
 */
export function fileLimitText(
  params: FileErrorParams | null | undefined,
  locale: string | undefined,
  t: TranslateFunction,
): string | null {
  const limit = params?.['limit'];
  const got = params?.['got'];
  const isName = typeof limit === 'string' && FILE_LIMIT_NAME.test(limit);
  const max = isName ? params?.['max'] : limit;
  if (max === undefined || got === undefined) {
    return null;
  }
  const name = isName ? limit : String(params?.['what'] ?? params?.['check'] ?? '');
  return t('chat.fileCard.limitDetail', {
    limit: limitValue(max, name, locale, t),
    got: limitValue(got, name, locale, t),
  });
}
