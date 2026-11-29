import { HIGHLIGHT_YOUTUBE_QUOTA_TIME_ZONE } from '../constants/highlight-youtube-quota.constants';

const quotaDayFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: HIGHLIGHT_YOUTUBE_QUOTA_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/**
 * The quota day (`YYYY-MM-DD`, Pacific time) an instant belongs to. The one key builder: the YouTube
 * uploader writes `highlight_youtube_quota_days` and `highlight_youtube_user_quota_days` with it,
 * and the admin overview reads `youtubeInsertsToday` with it. Built from parts, not from a locale's
 * date format, so the result never depends on the ICU data. Throws RangeError on an invalid Date.
 */
export function highlightQuotaDay(at: Date): string {
  const parts = quotaDayFormat.formatToParts(at);
  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((candidate) => candidate.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}
