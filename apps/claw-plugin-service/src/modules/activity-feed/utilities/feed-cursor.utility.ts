import { type FeedCursor } from '../types/activity-feed.types';

export function formatFeedCursor(at: Date, id: string): string {
  return `${at.toISOString()}|${id}`;
}

/** The DTO regex already shaped the string; a time that still does not parse reads as no cursor. */
export function parseFeedCursor(raw: string | undefined): FeedCursor | null {
  if (raw === undefined) return null;
  const separator = raw.indexOf('|');
  if (separator < 0) return null;
  const at = new Date(raw.slice(0, separator));
  return Number.isNaN(at.getTime()) ? null : { at, id: raw.slice(separator + 1) };
}
