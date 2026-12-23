import type { ConfirmationLocale } from '../../chat-messages/types/save-to-context.types';
import {
  BYTE_UNITS,
  DAY_FORMAT,
  MS_PER_MINUTE,
  TIME_UNITS,
} from '../constants/file-list-label.constants';
import type { FileDetail, ListedFile } from '../types/file-library.types';

function dayIn(locale: ConfirmationLocale): FileDetail {
  const format = new Intl.DateTimeFormat(locale, DAY_FORMAT);
  return ({ createdAt }) => {
    const date = new Date(createdAt ?? '');
    return Number.isNaN(date.getTime()) ? null : format.format(date);
  };
}

function sizeIn(locale: ConfirmationLocale): FileDetail {
  return ({ sizeBytes }) => {
    if (!Number.isFinite(sizeBytes)) {
      return null;
    }
    const [unit, bytes] = BYTE_UNITS.find(([, least]) => sizeBytes >= least) ?? ['byte', 1];
    const format = { style: 'unit', unit, unitDisplay: 'short', maximumFractionDigits: 1 } as const;
    return new Intl.NumberFormat(locale, format).format(sizeBytes / bytes);
  };
}

function ageIn(locale: ConfirmationLocale, now: Date): FileDetail {
  const format = new Intl.RelativeTimeFormat(locale);
  const justNow = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(0, 'second');
  return ({ createdAt }) => {
    const minutes = (new Date(createdAt ?? '').getTime() - now.getTime()) / MS_PER_MINUTE;
    if (Number.isNaN(minutes)) {
      return null;
    }
    const [unit, length] = TIME_UNITS.find(([, least]) => Math.abs(minutes) >= least) ?? [];
    return unit === undefined || length === undefined
      ? justNow
      : format.format(Math.trunc(minutes / length), unit);
  };
}

function comparable(item: ListedFile): string {
  return item.filename.normalize('NFC').toLowerCase();
}

/**
 * The names of a list the user chooses from. Files of one name get the day they came, then their size,
 * then how long ago, until no two read alike: "images.pdf (5 Dec 2026)".
 */
export function fileLabels(
  items: readonly ListedFile[],
  locale: ConfirmationLocale,
  now = new Date(),
): string[] {
  const details = [dayIn(locale), sizeIn(locale), ageIn(locale, now)];
  return items.map((item) => {
    let alike = items.filter((other) => comparable(other) === comparable(item));
    const said: string[] = [];
    for (const detail of details) {
      if (alike.length < 2) {
        break;
      }
      const own = detail(item);
      if (own !== null) {
        said.push(own);
        alike = alike.filter((other) => detail(other) === own);
      }
    }
    return said.length === 0 ? item.filename : `${item.filename} (${said.join(', ')})`;
  });
}
