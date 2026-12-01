// How the download time of Highlight Studio results is written (ADR-249): the exact moment in the
// reader's own time zone, and the time left, rounded down so it never promises more than there is.

import {
  HIGHLIGHT_MS_PER_DAY,
  HIGHLIGHT_MS_PER_HOUR,
  HIGHLIGHT_MS_PER_MINUTE,
} from '@/constants/highlight.constants';

/** "Dec 1, 2026, 02:00 PM GMT+2". Empty when the time cannot be read. */
export function formatHighlightDeadline(iso: string, locale: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(date);
}

function unit(value: number, name: 'day' | 'hour' | 'minute', locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'unit', unit: name, unitDisplay: 'short' }).format(
    value,
  );
}

/** "1 hr 20 min", or "6 days 3 hr"; `underAMinute` when less than a minute is left. */
export function formatHighlightTimeLeft(ms: number, locale: string, underAMinute: string): string {
  if (ms < HIGHLIGHT_MS_PER_MINUTE) {
    return underAMinute;
  }
  const days = Math.floor(ms / HIGHLIGHT_MS_PER_DAY);
  const hours = Math.floor((ms % HIGHLIGHT_MS_PER_DAY) / HIGHLIGHT_MS_PER_HOUR);
  const minutes = Math.floor((ms % HIGHLIGHT_MS_PER_HOUR) / HIGHLIGHT_MS_PER_MINUTE);
  const parts =
    days > 0
      ? [unit(days, 'day', locale), hours > 0 ? unit(hours, 'hour', locale) : '']
      : [
          hours > 0 ? unit(hours, 'hour', locale) : '',
          minutes > 0 ? unit(minutes, 'minute', locale) : '',
        ];
  return parts.filter((part) => part !== '').join(' ');
}
