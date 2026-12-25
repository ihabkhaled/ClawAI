import { formatStageDuration } from './format-duration.utility';

/**
 * Format a date string as a relative time label (e.g. "Yesterday", "Mon", "Jan 5").
 */
export function formatRelativeDate(
  dateString: string,
  locale: string,
  yesterdayLabel: string,
): string {
  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  if (diffDays === 0) {
    return date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  }
  if (diffDays === 1) {
    return yesterdayLabel;
  }
  if (diffDays < 7) {
    return date.toLocaleDateString(locale, { weekday: 'short' });
  }
  return date.toLocaleDateString(locale, { month: 'short', day: 'numeric' });
}

/**
 * Format a date string as a short date with time (e.g. "Jan 5, 10:30 AM").
 */
export function formatShortDateTime(dateString: string, locale: string): string {
  const date = new Date(dateString);
  return date.toLocaleDateString(locale, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Format a file size in bytes to a human-readable string (e.g. "1.5 KB").
 */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** A latency in the reader's units: whole milliseconds under a second, then seconds. */
export function formatLatency(ms: number, locale: string): string {
  return formatStageDuration(ms, locale);
}

/**
 * Format a token count to a compact string (e.g. "128K", "1.5M").
 */
export function formatContextTokens(tokens: number | null): string {
  if (tokens === null) {
    return '-';
  }
  if (tokens >= 1_000_000) {
    return `${(tokens / 1_000_000).toFixed(1)}M`;
  }
  if (tokens >= 1_000) {
    return `${(tokens / 1_000).toFixed(0)}K`;
  }
  return String(tokens);
}

/**
 * Format a date/time string using the user's locale.
 */
export function formatTimestamp(dateString: string): string {
  return new Date(dateString).toLocaleString();
}
