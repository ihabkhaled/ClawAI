export function formatDate(dateString: string): string {
  const date = new Date(dateString);
  return date.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatOptionalIsoDate(iso: string | null): string {
  if (iso === null) {
    return '—';
  }
  return new Date(iso).toLocaleString();
}

export function formatDateTimeSafe(iso: string | null | undefined, fallback = '—'): string {
  if (iso === null || iso === undefined || iso === '') {
    return fallback;
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return fallback;
  }
  return date.toLocaleString();
}

/** A date and time in the APP language (not the browser's), without seconds. */
export function formatAppDateTime(
  iso: string | null | undefined,
  locale: string,
  fallback = '—',
): string {
  const date = new Date(iso ?? '');
  if (Number.isNaN(date.getTime())) {
    return fallback;
  }
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}
