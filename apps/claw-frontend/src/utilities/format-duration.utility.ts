// A locale tag the runtime refuses must not break a progress bar.
function usableLocale(locale: string): string {
  try {
    return Intl.NumberFormat.supportedLocalesOf(locale)[0] ?? 'en';
  } catch {
    return 'en';
  }
}

function formatUnit(
  value: number,
  locale: string,
  options: Pick<Intl.NumberFormatOptions, 'unit' | 'unitDisplay' | 'minimumFractionDigits'>,
): string {
  const safe = Number.isFinite(value) && value > 0 ? value : 0;
  return new Intl.NumberFormat(`${usableLocale(locale)}-u-nu-latn`, {
    style: 'unit',
    maximumFractionDigits: options.minimumFractionDigits ?? 0,
    ...options,
  }).format(safe);
}

/** An elapsed or remaining time in the reader's units: "1m 5s", "1 د و5 ث". */
export function formatDuration(ms: number, locale: string): string {
  const totalSeconds = Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0;
  const unit = (value: number, name: 'hour' | 'minute' | 'second'): string =>
    formatUnit(value, locale, { unit: name, unitDisplay: 'narrow' });
  const list = (parts: string[]): string =>
    new Intl.ListFormat(usableLocale(locale), { style: 'narrow', type: 'unit' }).format(parts);

  if (totalSeconds < 60) {
    return unit(totalSeconds, 'second');
  }
  const minutes = Math.floor(totalSeconds / 60);
  if (minutes < 60) {
    return list([unit(minutes, 'minute'), unit(totalSeconds % 60, 'second')]);
  }
  return list([unit(Math.floor(minutes / 60), 'hour'), unit(minutes % 60, 'minute')]);
}

/** A response time: "250 ms" in the reader's language. */
export function formatMilliseconds(ms: number, locale: string): string {
  return formatUnit(ms, locale, { unit: 'millisecond', unitDisplay: 'short' });
}

// A position inside a media file: 83_000 → `01:23`, 3_723_000 → `1:02:03`.
// The same clock chat-service writes into a video's timestamped block.
export function formatMediaClock(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mmss = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  return hours > 0 ? `${String(hours)}:${mmss}` : mmss;
}

export function formatSpeed(bytesPerSec: number, locale: string): string {
  const usable = Number.isFinite(bytesPerSec) && bytesPerSec > 0 ? bytesPerSec : 0;
  const mbPerSec = usable / (1024 * 1024);
  if (mbPerSec >= 1) {
    return formatUnit(mbPerSec, locale, {
      unit: 'megabyte-per-second',
      unitDisplay: 'short',
      minimumFractionDigits: 1,
    });
  }
  return usable === 0
    ? formatUnit(0, locale, { unit: 'megabyte-per-second', unitDisplay: 'short' })
    : formatUnit(usable / 1024, locale, { unit: 'kilobyte-per-second', unitDisplay: 'short' });
}

/**
 * A live-metric time in the reader's units: tenths of a second under a minute ("0.9s"), then
 * minutes and seconds ("1m 4s"). Non-finite or negative input reads as 0.
 */
export function formatElapsed(ms: number, locale: string): string {
  const seconds = Number.isFinite(ms) && ms > 0 ? ms / 1000 : 0;
  if (seconds < 60) {
    return formatUnit(seconds, locale, {
      unit: 'second',
      unitDisplay: 'narrow',
      minimumFractionDigits: 1,
    });
  }
  const minutes = Math.floor(seconds / 60);
  const remainder = Math.round(seconds % 60);
  const list = new Intl.ListFormat(usableLocale(locale), { style: 'narrow', type: 'unit' });
  return list.format([
    formatUnit(minutes, locale, { unit: 'minute', unitDisplay: 'narrow' }),
    formatUnit(remainder, locale, { unit: 'second', unitDisplay: 'narrow' }),
  ]);
}

/**
 * A stage length for the bottleneck legend: whole milliseconds under a second, then the live-metric
 * form. A negative or non-finite value is a dash, so the screen never shows NaN or a false 0.
 */
export function formatStageDuration(ms: number, locale: string): string {
  if (!Number.isFinite(ms) || ms < 0) {
    return '—';
  }
  if (ms < 1000) {
    return formatUnit(Math.round(ms), locale, { unit: 'millisecond', unitDisplay: 'narrow' });
  }
  return formatElapsed(ms, locale);
}
