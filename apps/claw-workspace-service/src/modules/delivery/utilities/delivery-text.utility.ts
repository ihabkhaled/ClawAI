import { type FileProvenance, Locale } from '@claw/shared-types';

import { DELIVERY_TRANSLATIONS } from '../delivery-translations';
import {
  DELIVERY_BYTES_PER_MB,
  DELIVERY_FILENAME_MAX_CHARS,
} from '../constants/delivery.constants';
import { isPlatformMedia } from './delivery-provenance.utility';

/** A name safe for a mail header and a Drive entry: no path, no control or bidi characters. */
export function safeDeliveryFilename(raw: string): string {
  const last = raw.split(/[/\\]/).reverse().find(Boolean) ?? '';
  const cleaned = last
    .replaceAll(/[\p{Cc}\p{Cf}]/gu, '')
    .replace(/^\.+/, '')
    .trim();
  if (cleaned === '') return 'file';
  const characters = [...cleaned];
  if (characters.length <= DELIVERY_FILENAME_MAX_CHARS) return cleaned;
  // The stem is cut, never the extension: without it the file does not open.
  const extension = /\.[^.]{1,20}$/u.exec(cleaned)?.[0] ?? '';
  return `${characters.slice(0, DELIVERY_FILENAME_MAX_CHARS - [...extension].length).join('')}${extension}`;
}

/** A byte limit as the messages name it, in MB with at most one decimal, rounded down. */
export function deliveryLimitMb(bytes: number): number {
  return Math.floor(bytes / (DELIVERY_BYTES_PER_MB / 10)) / 10;
}

export function deliveryLocale(language: string): Locale {
  return Object.values(Locale).find((value) => value === language) ?? Locale.EN;
}

/** What goes with a copy of platform media, by mail or on Drive; null for any other file. */
export function platformNote(language: string, provenance: FileProvenance): string | null {
  return isPlatformMedia(provenance)
    ? DELIVERY_TRANSLATIONS[deliveryLocale(language)].platformNote
    : null;
}

export function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
