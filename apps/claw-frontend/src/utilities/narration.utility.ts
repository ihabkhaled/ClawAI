import { FILE_TURN_STAGE_PREFIX } from '@/constants/file-studio.constants';
import {
  MEDIA_LINK_FAILURE_KEYS,
  MEDIA_TRANSCRIPT_REFUSAL_KEYS,
  MEDIA_WATCH_REFUSAL_KEYS,
  PLATFORM_BLOCKED_REASON_KEYS,
  PLATFORM_PROVENANCE_READ_KEYS,
} from '@/constants/narration.constants';
import { FETCH_STRATEGY_KEYS } from '@/constants/research.constants';
import { Locale } from '@/enums/locale.enum';
import { NarrationKind } from '@/enums/narration-kind.enum';
import type { VisibleProgressStage } from '@/types/chat.types';
import type { TranslateFunction } from '@/types/i18n.types';
import type { NarrationEntry } from '@/types/narration.types';
import { formatNarratedProviders } from '@/utilities/context-warning.utility';
import {
  describeBackToAi,
  describeReplanned,
  describeSearchCounters,
  describeSearchStarted,
  withNarrationCounters,
} from '@/utilities/narration-counters.utility';

const KINDS = new Set<string>(Object.values(NarrationKind));

/** A work log with one more line; a line already in it (a reconnect replays frames) is not added twice. */
export function appendNarrationEntry(
  entries: readonly NarrationEntry[],
  entry: NarrationEntry | undefined,
): NarrationEntry[] {
  return entry === undefined || entries.some((line) => line.id === entry.id)
    ? [...entries]
    : [...entries, entry];
}

/** True once the turn has reported a file step ("Reading your file", "Making the file", "Checking the result"). */
export function hasFileTurnStage(stages: readonly VisibleProgressStage[] | undefined): boolean {
  return stages?.some((stage) => stage.id.startsWith(FILE_TURN_STAGE_PREFIX)) ?? false;
}

/**
 * The work log of a file turn without the research planner's opening line. "I can answer directly" is
 * about a question, and is wrong for a turn that read, made and checked a file.
 */
export function withoutPlannerLine(entries: readonly NarrationEntry[]): NarrationEntry[] {
  return entries.filter((entry) => entry.kind !== NarrationKind.PLANNED);
}

/** Kinds where the AI is speaking in its own words, rendered as the AI. */
export function isAiVoice(entry: NarrationEntry): boolean {
  return (
    (entry.kind === NarrationKind.PLANNED ||
      entry.kind === NarrationKind.REPLANNED ||
      entry.kind === NarrationKind.AI_THOUGHT) &&
    typeof entry.text === 'string' &&
    entry.text.length > 0
  );
}

/**
 * One log line as the reader sees it, in their language.
 *
 * The planner's own sentence is shown verbatim; every other line is built from
 * its kind and params, so "Done crawling: 14 pages read" reads correctly in all
 * thirteen locales. A count here is always what was READ, never what was found
 * (rule 41).
 *
 * `locale` picks plural forms and names languages ("Spanisch" for a German
 * reader); research-round counters are added only when chat-service sent them
 * (narration-counters.utility.ts).
 */
export function describeNarrationEntry(
  entry: NarrationEntry,
  t: TranslateFunction,
  locale: string = Locale.EN,
): string {
  const params = entry.params ?? {};
  switch (entry.kind) {
    case NarrationKind.PLANNED:
    case NarrationKind.AI_THOUGHT:
      return entry.text ?? '';
    case NarrationKind.INFO_MISSING:
      return t('narration.infoMissing');
    case NarrationKind.REPLANNED:
      return describeReplanned(entry.text ?? '', params, t, locale);
    case NarrationKind.CRAWL_STARTED:
      return t('narration.crawlStarted', { urls: String(params['urls'] ?? '') });
    case NarrationKind.CRAWL_PROGRESS:
      return describeCrawlProgress(params, t);
    case NarrationKind.CRAWL_DONE:
      return t('narration.crawlDone', { count: Number(params['count'] ?? 0) });
    case NarrationKind.BACK_TO_AI:
      return describeBackToAi(params, t);
    case NarrationKind.SEARCH_STARTED:
      return describeSearchStarted(params, t, locale);
    case NarrationKind.SEARCH_DONE: {
      const count = Number(params['count'] ?? 0);
      // Older chat-service builds omit `providers`; they keep the plain line.
      const providers = formatNarratedProviders(params['providers']);
      const base =
        providers.length > 0
          ? t('narration.searchDoneWithProviders', { providers, count })
          : t('narration.searchDone', { count });
      return withNarrationCounters(base, describeSearchCounters(params, t, locale));
    }
    case NarrationKind.RESEARCH_FAILED:
      return t('narration.researchFailed');
    case NarrationKind.PAGE_READ: {
      const host = String(params['host'] ?? '');
      const strategy = describeFetchStrategy(String(params['strategy'] ?? ''), t);
      const blocked = String(params['blocked'] ?? '');
      return blocked.length > 0
        ? t('narration.pageReadAfter', {
            host,
            strategy,
            blocked: describeFetchStrategy(blocked, t),
          })
        : t('narration.pageRead', { host, strategy });
    }
    case NarrationKind.LONG_INPUT:
      return withLaneModel(describeLongInput(params, t), params);
    case NarrationKind.LONG_OUTPUT:
      return withLaneModel(
        t('narration.longOutputPart', { part: Number(params['part'] ?? 2) }),
        params,
      );
    case NarrationKind.MEDIA_LINK_READ:
    case NarrationKind.MEDIA_LINK_DOWNLOADING:
    case NarrationKind.MEDIA_LINK_TRANSCRIBING:
    case NarrationKind.MEDIA_LINK_FAILED:
    case NarrationKind.MEDIA_LINK_NO_TRANSCRIPT:
    case NarrationKind.MEDIA_LINK_SKIPPED:
      return describeMediaLink(entry.kind, params, t);
    case NarrationKind.AI_THINKING: {
      const model = String(params['model'] ?? '');
      return model.length > 0
        ? t('narration.aiThinkingWithModel', { model })
        : t('narration.aiThinking');
    }
    default:
      return '';
  }
}

/** The steps of reading a linked video or page, and why one was not read or watched (ADR-271, ADR-275). */
function describeMediaLink(
  kind: NarrationKind,
  params: Record<string, string | number>,
  t: TranslateFunction,
): string {
  const title = String(params['title'] ?? '');
  switch (kind) {
    case NarrationKind.MEDIA_LINK_READ:
      return t(
        reasonKey(PLATFORM_PROVENANCE_READ_KEYS, params['provenance'], 'narration.mediaRead'),
        { title, platform: String(params['platform'] ?? '') },
      );
    case NarrationKind.MEDIA_LINK_DOWNLOADING:
      return params['media'] === 'image'
        ? t('narration.mediaDownloadingImage', { title })
        : t('narration.mediaDownloading', { title });
    case NarrationKind.MEDIA_LINK_TRANSCRIBING:
      return t('narration.mediaTranscribing', { title });
    case NarrationKind.MEDIA_LINK_NO_TRANSCRIPT:
      return t(
        reasonKey(MEDIA_TRANSCRIPT_REFUSAL_KEYS, params['reason'], 'narration.mediaCreditUnknown'),
        { title },
      );
    case NarrationKind.MEDIA_LINK_SKIPPED:
      return t('narration.mediaSkipped', {
        title,
        reason: t(
          reasonKey(MEDIA_WATCH_REFUSAL_KEYS, params['reason'], 'narration.mediaSkipPlanUnknown'),
        ),
      });
    default:
      // Only the captions failed: the title and description were still read and used.
      if (params['captionsUnread'] !== undefined) {
        return t('narration.mediaCaptionsUnread', { host: String(params['host'] ?? '') });
      }
      return t('narration.mediaFailed', {
        host: String(params['host'] ?? ''),
        reason: t(failureReasonKey(params)),
      });
  }
}

/** A platform page's own reason when it sent a known one; else the sentence of the failure code. */
function failureReasonKey(params: Record<string, string | number>): string {
  return reasonKey(
    PLATFORM_BLOCKED_REASON_KEYS,
    params['blockedReason'],
    reasonKey(MEDIA_LINK_FAILURE_KEYS, params['code'], 'narration.mediaFailureUnavailable'),
  );
}

/** A code a newer server sends has no sentence yet: the general one is shown, never the code. */
function reasonKey(
  keys: Readonly<Record<string, string>>,
  code: string | number | undefined,
  fallback: string,
): string {
  return new Map(Object.entries(keys)).get(String(code ?? '')) ?? fallback;
}

/**
 * A side-by-side surface (Compare, Consensus, Escalation) names the model that is reading or still writing; its id is
 * a product name, so it is added after a separator in every language rather than translated.
 */
function withLaneModel(line: string, params: Record<string, string | number>): string {
  const model = String(params['model'] ?? '');
  return model.length > 0 ? `${line} · ${model}` : line;
}

/** "Reading all 12 parts of x.txt", "Read 30 of 120 parts of x.txt", "Read all 12 parts of x.txt" (ADR-231). */
function describeLongInput(params: Record<string, string | number>, t: TranslateFunction): string {
  const name = String(params['name'] ?? '');
  const parts = Number(params['parts'] ?? 0);
  const done = Number(params['done'] ?? 0);
  if (done <= 0) {
    return t('narration.longInputReading', { name, parts });
  }
  return done >= parts
    ? t('narration.longInputDone', { name, parts })
    : t('narration.longInputProgress', { name, parts, done });
}

/** A fetch tier's name in the reader's language; an unknown kind is shown as-is (a newer server). */
export function describeFetchStrategy(kind: string, t: TranslateFunction): string {
  const key = FETCH_STRATEGY_KEYS[kind];
  return key === undefined ? kind : t(key);
}

function describeCrawlProgress(
  params: Record<string, string | number>,
  t: TranslateFunction,
): string {
  const pagesFetched = Number(params['pagesFetched'] ?? 0);
  const pagesDiscovered = Number(params['pagesDiscovered'] ?? 0);
  switch (params['phase']) {
    case 'robots':
      return t('narration.crawlProgressRobots');
    case 'sitemap':
      return t('narration.crawlProgressSitemap', { pagesDiscovered });
    case 'feed':
      return t('narration.crawlProgressFeed');
    default:
      return t('narration.crawlProgressPage', { pagesFetched, pagesDiscovered });
  }
}

/**
 * The work log stored on an answer, or [] — read defensively, because
 * metadata is untyped JSON and a message stored before this existed has none.
 */
export function getStoredNarration(metadata: unknown): NarrationEntry[] {
  if (typeof metadata !== 'object' || metadata === null) {
    return [];
  }
  const raw = (metadata as Record<string, unknown>)['narration'];
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.filter(
    (entry): entry is NarrationEntry =>
      typeof entry === 'object' &&
      entry !== null &&
      typeof (entry as NarrationEntry).id === 'string' &&
      KINDS.has((entry as NarrationEntry).kind),
  );
}
