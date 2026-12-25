import type { HighlightSourceFetchQuality } from '@claw/shared-types';

import { cleanHighlightTitle } from '../../media/utilities/highlight-probe-parse.utility';
import {
  HIGHLIGHT_SOURCE_FETCH_EMPTY_ITEM_KEY,
  HIGHLIGHT_SOURCE_FETCH_EXTENSIONS,
  HIGHLIGHT_SOURCE_FETCH_LINK_HOST_SUFFIXES,
  HIGHLIGHT_SOURCE_FETCH_LINK_MAX_CHARS,
  HIGHLIGHT_SOURCE_FETCH_LINK_PORT,
  HIGHLIGHT_SOURCE_FETCH_MS_PER_SECOND,
  HIGHLIGHT_SOURCE_FETCH_PLAN_LIMIT_STATUS,
  HIGHLIGHT_SOURCE_FETCH_USD_ROUNDING,
} from '../constants/highlight-source-fetch-vendor.constants';
import { HighlightSourceFetchError } from '../errors/highlight-source-fetch.error';
import {
  highlightSourceFetchAccountSchema,
  highlightSourceFetchFactsItemSchema,
  highlightSourceFetchLimitsSchema,
  highlightSourceFetchLinkItemSchema,
  highlightSourceFetchRunSchema,
} from '../schemas/highlight-source-fetch-answer.schema';
import type {
  HighlightSourceFetchFactsItem,
  HighlightSourceFetchFormat,
} from '../types/highlight-source-fetch-answer.types';
import type {
  HighlightSourceFetchFacts,
  HighlightSourceFetchLink,
} from '../types/highlight-source-fetch.types';

/** The formats a facts item lists, as numbers; entries with no usable frame size are dropped. */
function listedFormats(
  streamingData: HighlightSourceFetchFactsItem['streamingData'],
): HighlightSourceFetchFormat[] {
  const entries = [...(streamingData?.formats ?? []), ...(streamingData?.adaptiveFormats ?? [])];
  const formats: HighlightSourceFetchFormat[] = [];
  for (const { height, width, contentLength } of entries) {
    if (typeof height !== 'number' || typeof width !== 'number' || height <= 0 || width <= 0)
      continue;
    const bytes = Number(contentLength);
    formats.push({
      width,
      height,
      bytes: Number.isFinite(bytes) && bytes > 0 ? bytes : null,
    });
  }
  return formats;
}

/** The tallest listed format not above `maxHeight`, or null when none is listed. */
export function pickHighlightSourceFetchFormat(
  formats: readonly HighlightSourceFetchFormat[],
  maxHeight: number,
): HighlightSourceFetchFormat | null {
  let best: HighlightSourceFetchFormat | null = null;
  for (const format of formats) {
    if (format.height > maxHeight) continue;
    if (best === null || format.height > best.height) best = format;
  }
  return best;
}

/**
 * One item of the facts actor, as facts. The length is seconds in the answer and must be a positive
 * number for a video that is neither live nor private (those two are refused by their own flags and
 * may carry no length). The size and frame size are those of the tallest listed format at or below
 * `maxHeight`.
 */
export function parseHighlightSourceFetchFacts(
  item: unknown,
  maxHeight: number,
): HighlightSourceFetchFacts {
  const parsed = highlightSourceFetchFactsItemSchema.safeParse(item);
  if (!parsed.success) throw new HighlightSourceFetchError('NO_RESULT');
  const { id, title, duration, isLive = false, isPrivate = false, streamingData } = parsed.data;
  const seconds = duration ?? 0;
  if (!isLive && !isPrivate && seconds <= 0) throw new HighlightSourceFetchError('NO_RESULT');
  const format = pickHighlightSourceFetchFormat(listedFormats(streamingData), maxHeight);
  return {
    videoId: id,
    title: cleanHighlightTitle(title),
    durationMs: Math.max(0, Math.round(seconds * HIGHLIGHT_SOURCE_FETCH_MS_PER_SECOND)),
    isLive,
    isPrivate,
    width: format?.width ?? null,
    height: format?.height ?? null,
    reportedBytes: format?.bytes ?? null,
  };
}

/** True for https on the default port, no credentials, on one of the vendor's own file hosts. */
export function isHighlightSourceFetchLinkAllowed(raw: string): boolean {
  if (raw.length > HIGHLIGHT_SOURCE_FETCH_LINK_MAX_CHARS) return false;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  if (url.port !== '' && url.port !== HIGHLIGHT_SOURCE_FETCH_LINK_PORT) return false;
  if (url.username !== '' || url.password !== '') return false;
  const host = url.hostname.toLowerCase();
  return HIGHLIGHT_SOURCE_FETCH_LINK_HOST_SUFFIXES.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`),
  );
}

/** The lower-case extension after the last dot of the file name when it is a known container. */
export function highlightSourceFetchExtensionOf(filename: string): string | null {
  const dot = filename.lastIndexOf('.');
  if (dot < 0) return null;
  const extension = filename.slice(dot + 1).toLowerCase();
  return HIGHLIGHT_SOURCE_FETCH_EXTENSIONS.has(extension) ? extension : null;
}

/**
 * One item of the download actor, as a link. A refusal, a link off the vendor's hosts, a file name
 * with an unknown extension and an answer for another video are all NO_RESULT.
 */
export function parseHighlightSourceFetchLink(
  item: unknown,
  quality: HighlightSourceFetchQuality,
  expectedVideoId: string,
): HighlightSourceFetchLink {
  const parsed = highlightSourceFetchLinkItemSchema.safeParse(item);
  if (!parsed.success || !parsed.data.ok) throw new HighlightSourceFetchError('NO_RESULT');
  const { video_id: videoId, filename, download_url: url } = parsed.data;
  if (videoId !== expectedVideoId) throw new HighlightSourceFetchError('NO_RESULT');
  if (typeof url !== 'string' || !isHighlightSourceFetchLinkAllowed(url)) {
    throw new HighlightSourceFetchError('NO_RESULT');
  }
  const extension = highlightSourceFetchExtensionOf(filename ?? '');
  if (extension === null) throw new HighlightSourceFetchError('NO_RESULT');
  return { url, extension, height: quality };
}

/** The plan name from the account answer, or null. Nothing else of the body is read. */
export function parseHighlightSourceFetchPlan(body: unknown): string | null {
  const parsed = highlightSourceFetchAccountSchema.safeParse(body);
  if (!parsed.success) throw new HighlightSourceFetchError('NO_RESULT');
  const plan = parsed.data.data.plan;
  return plan?.name ?? plan?.id ?? null;
}

/** Cap minus usage this month in USD, or null when either figure is not clearly there. */
export function parseHighlightSourceFetchCreditLeft(body: unknown): number | null {
  const parsed = highlightSourceFetchLimitsSchema.safeParse(body);
  if (!parsed.success) return null;
  const cap = parsed.data.data.limits?.maxMonthlyUsageUsd;
  const used = parsed.data.data.current?.monthlyUsageUsd;
  return typeof cap !== 'number' || typeof used !== 'number' || cap < 0 || used < 0
    ? null
    : Math.round(Math.max(0, cap - used) * HIGHLIGHT_SOURCE_FETCH_USD_ROUNDING) /
        HIGHLIGHT_SOURCE_FETCH_USD_ROUNDING;
}

/** True when every item is the actor's "no results" placeholder. */
export function isHighlightSourceFetchPlaceholderOnly(items: readonly unknown[]): boolean {
  return items.every(
    (item) =>
      typeof item === 'object' &&
      item !== null &&
      Object.hasOwn(item, HIGHLIGHT_SOURCE_FETCH_EMPTY_ITEM_KEY),
  );
}

/** True when a run's status says the account's plan is refused. */
export function isHighlightSourceFetchPlanLimit(body: unknown): boolean {
  const parsed = highlightSourceFetchRunSchema.safeParse(body);
  return (
    parsed.success &&
    HIGHLIGHT_SOURCE_FETCH_PLAN_LIMIT_STATUS.test(parsed.data.data.statusMessage ?? '')
  );
}
