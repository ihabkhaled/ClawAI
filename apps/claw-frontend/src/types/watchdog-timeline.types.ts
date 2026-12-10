import type { WatchdogTimelineEntryType } from '@/enums/watchdog-timeline-entry.enum';

import type { TranslateFunction } from './i18n.types';
import type { WatchdogAlert, WatchdogLoadError } from './security-watchdog.types';
import type { WatchdogEvent, WatchdogListPage } from './watchdog-explorer.types';

/** One step of the timeline: page N of the events and page N of the alerts. */
export type WatchdogTimelinePage = {
  events: WatchdogListPage<WatchdogEvent>;
  alerts: WatchdogListPage<WatchdogAlert>;
};

export type WatchdogTimelineEntry = {
  /** Unique across both lists. */
  id: string;
  type: WatchdogTimelineEntryType;
  at: string;
  kind: string | null;
  /** May quote the attacker: shown as plain text only. */
  summary: string;
  outcome: string | null;
};

export type WatchdogTimelineController = {
  entries: WatchdogTimelineEntry[];
  isLoading: boolean;
  isError: boolean;
  error: WatchdogLoadError | null;
  hasOlder: boolean;
  isLoadingOlder: boolean;
  showOlder: () => void;
  retry: () => void;
};

export type WatchdogAddressTimelineProps = {
  timeline: WatchdogTimelineController;
  t: TranslateFunction;
};

export type WatchdogTimelineRowProps = {
  entry: WatchdogTimelineEntry;
  t: TranslateFunction;
};
