import {
  WATCHDOG_TIMELINE_BAN_KINDS,
  WATCHDOG_TIMELINE_SIGN_IN_KINDS,
  WATCHDOG_TIMELINE_TYPE_LABEL_KEYS,
} from '@/constants/watchdog-timeline.constants';
import { WatchdogTimelineEntryType } from '@/enums/watchdog-timeline-entry.enum';
import type { TranslateFunction } from '@/types/i18n.types';
import type { WatchdogAlert } from '@/types/security-watchdog.types';
import type { WatchdogEvent } from '@/types/watchdog-explorer.types';
import type { WatchdogTimelineEntry, WatchdogTimelinePage } from '@/types/watchdog-timeline.types';

function getEventType(event: WatchdogEvent): WatchdogTimelineEntryType {
  const kind = event.kind ?? '';
  if (WATCHDOG_TIMELINE_BAN_KINDS.includes(kind)) {
    return WatchdogTimelineEntryType.BAN;
  }
  if (WATCHDOG_TIMELINE_SIGN_IN_KINDS.includes(kind)) {
    return WatchdogTimelineEntryType.SIGN_IN;
  }
  // Only an event about a request records what the server answered.
  return typeof event.outcome === 'string'
    ? WatchdogTimelineEntryType.REQUEST
    : WatchdogTimelineEntryType.OTHER;
}

function fromEvent(event: WatchdogEvent): WatchdogTimelineEntry {
  return {
    id: `event-${event.id}`,
    type: getEventType(event),
    at: event.detectedAt,
    kind: event.kind,
    summary: event.summary,
    outcome: event.outcome ?? null,
  };
}

function fromAlert(alert: WatchdogAlert): WatchdogTimelineEntry {
  return {
    id: `alert-${alert.id}`,
    type: WatchdogTimelineEntryType.ALERT,
    at: alert.createdAt,
    kind: alert.kind ?? null,
    summary: alert.explanation,
    outcome: alert.outcome ?? null,
  };
}

export function hasOlderWatchdogTimelinePage(
  last: WatchdogTimelinePage,
  loadedPages: number,
): boolean {
  return loadedPages < Math.max(last.events.totalPages, last.alerts.totalPages);
}

/**
 * Both lists merged, newest first. While one list still has older rows, nothing older than its last
 * loaded row is shown: otherwise a later page would slot rows in above lines already read.
 */
export function buildWatchdogTimeline(
  pages: readonly WatchdogTimelinePage[],
  address: string,
): WatchdogTimelineEntry[] {
  const last = pages.at(-1);
  if (last === undefined) {
    return [];
  }
  const events = pages.flatMap((page) => page.events.items);
  const alerts = pages.flatMap((page) => page.alerts.items);
  const floors = [
    pages.length < last.events.totalPages ? events.at(-1)?.detectedAt : undefined,
    pages.length < last.alerts.totalPages ? alerts.at(-1)?.createdAt : undefined,
  ].flatMap((at) => (at === undefined ? [] : [Date.parse(at)]));
  const floor = Math.max(...floors, Number.NEGATIVE_INFINITY);
  const wanted = address.toLowerCase();
  const entries = [
    ...events.map(fromEvent),
    ...alerts.filter((alert) => alert.source?.toLowerCase() === wanted).map(fromAlert),
  ];
  // A row that arrived between two page loads can come twice.
  return [...new Map(entries.map((entry) => [entry.id, entry])).values()]
    .filter((entry) => Date.parse(entry.at) >= floor)
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

export function getWatchdogTimelineTypeLabel(
  t: TranslateFunction,
  type: WatchdogTimelineEntryType,
): string {
  return t(WATCHDOG_TIMELINE_TYPE_LABEL_KEYS[type]);
}
