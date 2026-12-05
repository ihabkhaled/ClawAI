// Reading a length out of what a site hands over, when its page states none. Pure; every value is
// untrusted, and anything unclear is "unknown" (the source is then refused).

import {
  HIGHLIGHT_FORMAT_LINKS_MAX,
  HIGHLIGHT_INSTAGRAM_HINT_MAX_CHARS,
  HIGHLIGHT_INSTAGRAM_HINT_PARAM,
  HIGHLIGHT_MEASURED_DURATION_HOSTS,
  HIGHLIGHT_PLAYLIST_END_TAG,
  HIGHLIGHT_PLAYLIST_HEADER,
  HIGHLIGHT_PLAYLIST_MAX_SEGMENT_SECONDS,
  HIGHLIGHT_PLAYLIST_SEGMENT_PATTERN,
  HIGHLIGHT_PLAYLIST_SEGMENT_TAG,
  HIGHLIGHT_PLAYLIST_VARIANT_TAG,
} from '../constants/highlight-duration.constants';
import {
  highlightFormatLinksSchema,
  highlightInstagramHintSchema,
} from '../schemas/highlight-duration.schema';

export function isHighlightMeasuredDurationUrl(watchUrl: string): boolean {
  return (
    URL.canParse(watchUrl) &&
    HIGHLIGHT_MEASURED_DURATION_HOSTS.has(new URL(watchUrl).hostname.toLowerCase())
  );
}

function json(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** The format links the probe line carries; none when it carries none. */
export function highlightFormatLinks(output: string): string[] {
  const parsed = highlightFormatLinksSchema.safeParse(json(output.trim()));
  return parsed.success
    ? Object.values(parsed.data).flat().slice(0, HIGHLIGHT_FORMAT_LINKS_MAX)
    : [];
}

/**
 * The length of a FINISHED media playlist: the sum of its segments. An unfinished one is a live
 * stream, a master playlist lists no segment, and one unreadable segment line makes it unknown.
 */
export function highlightPlaylistSeconds(text: string): number | null {
  const lines = text.split('\n').map((line) => line.trim());
  const finished =
    lines[0] === HIGHLIGHT_PLAYLIST_HEADER &&
    lines.includes(HIGHLIGHT_PLAYLIST_END_TAG) &&
    !lines.some((line) => line.startsWith(HIGHLIGHT_PLAYLIST_VARIANT_TAG));
  if (!finished) return null;
  let total = 0;
  for (const line of lines) {
    if (!line.startsWith(HIGHLIGHT_PLAYLIST_SEGMENT_TAG)) continue;
    const seconds = Number(HIGHLIGHT_PLAYLIST_SEGMENT_PATTERN.exec(line)?.[1] ?? Number.NaN);
    if (!(seconds >= 0 && seconds <= HIGHLIGHT_PLAYLIST_MAX_SEGMENT_SECONDS)) return null;
    total += seconds;
  }
  return total > 0 ? Math.round(total * 1000) / 1000 : null;
}

function hintOf(link: string): number | null {
  if (!URL.canParse(link)) return null;
  const value = new URL(link).searchParams.get(HIGHLIGHT_INSTAGRAM_HINT_PARAM);
  if (value === null || value.length > HIGHLIGHT_INSTAGRAM_HINT_MAX_CHARS) return null;
  const text = Buffer.from(value, 'base64url').toString('utf8');
  const parsed = highlightInstagramHintSchema.safeParse(json(text));
  return parsed.success ? parsed.data.duration_s : null;
}

/** The longest length Instagram's media links state; null when none states one. */
export function highlightHintSeconds(links: readonly string[]): number | null {
  const hints = links.map((link) => hintOf(link)).filter((seconds) => seconds !== null);
  return hints.length > 0 ? Math.max(...hints) : null;
}
