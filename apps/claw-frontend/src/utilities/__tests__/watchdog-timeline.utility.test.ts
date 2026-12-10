import { describe, expect, it } from 'vitest';

import { Locale } from '@/enums/locale.enum';
import { WatchdogTimelineEntryType } from '@/enums/watchdog-timeline-entry.enum';
import { WATCHDOG_TIMELINE_TRANSLATIONS } from '@/lib/i18n/locales/watchdog-timeline-translations';
import type { WatchdogAlert } from '@/types/security-watchdog.types';
import type { WatchdogEvent, WatchdogListPage } from '@/types/watchdog-explorer.types';
import type { WatchdogTimelinePage } from '@/types/watchdog-timeline.types';
import {
  buildWatchdogTimeline,
  hasOlderWatchdogTimelinePage,
} from '@/utilities/watchdog-timeline.utility';

const ADDRESS = '192.0.2.5';
const day = (n: number): string => `2026-12-${String(n).padStart(2, '0')}T00:00:00.000Z`;

const event = (id: string, at: number, kind: string, outcome: string | null = null) =>
  ({ id, detectedAt: day(at), kind, outcome, summary: id }) as WatchdogEvent;
const alert = (id: string, at: number, source = ADDRESS) =>
  ({ id, createdAt: day(at), source, explanation: id }) as WatchdogAlert;

function list<T>(items: T[], totalPages = 1): WatchdogListPage<T> {
  return { items, totalPages, total: items.length, page: 1, pageSize: 25, facets: {} };
}

const ids = (pages: WatchdogTimelinePage[]): string[] =>
  buildWatchdogTimeline(pages, ADDRESS).map((entry) => entry.id);

describe('buildWatchdogTimeline', () => {
  it('merges both lists newest first and names each line', () => {
    const entries = buildWatchdogTimeline(
      [
        {
          events: list([
            event('request', 8, 'attack-signature', 'refused-at-edge'),
            event('ban', 6, 'fail2ban-ban'),
            event('login', 4, 'auth-failure-burst'),
            event('other', 2, 'config-drift'),
          ]),
          alerts: list([alert('a', 7)]),
        },
      ],
      ADDRESS,
    );
    expect(entries.map((entry) => entry.type)).toEqual([
      WatchdogTimelineEntryType.REQUEST,
      WatchdogTimelineEntryType.ALERT,
      WatchdogTimelineEntryType.BAN,
      WatchdogTimelineEntryType.SIGN_IN,
      WatchdogTimelineEntryType.OTHER,
    ]);
  });

  it('drops alerts of a longer address the text search also matched', () => {
    expect(
      ids([
        { events: list([]), alerts: list([alert('mine', 3), alert('other', 4, '192.0.2.50')]) },
      ]),
    ).toEqual(['alert-mine']);
  });

  it('holds back rows older than what a list with more pages has reached', () => {
    const first = {
      events: list([event('e9', 9, 'x'), event('e8', 8, 'x')], 2),
      alerts: list([alert('a8', 8), alert('a3', 3)]),
    };
    expect(ids([first])).toEqual(['event-e9', 'event-e8', 'alert-a8']);
    const second = { events: list([event('e2', 2, 'x')], 2), alerts: list([]) };
    expect(ids([first, second])).toEqual([
      'event-e9',
      'event-e8',
      'alert-a8',
      'alert-a3',
      'event-e2',
    ]);
  });

  it('shows a row once when it came on two pages', () => {
    const page = { events: list([event('e1', 1, 'x')]), alerts: list([]) };
    expect(ids([page, page])).toEqual(['event-e1']);
  });

  it('is empty with nothing loaded', () => {
    expect(buildWatchdogTimeline([], ADDRESS)).toEqual([]);
  });

  it('knows when either list has an older page', () => {
    const page = { events: list([], 1), alerts: list([], 3) };
    expect(hasOlderWatchdogTimelinePage(page, 2)).toBe(true);
    expect(hasOlderWatchdogTimelinePage(page, 3)).toBe(false);
  });
});

describe('timeline copy', () => {
  it('is filled in all 13 locales', () => {
    const locales = Object.values(Locale);
    expect(locales).toHaveLength(13);
    for (const locale of locales) {
      const { type, ...copy } = WATCHDOG_TIMELINE_TRANSLATIONS[locale];
      for (const text of [...Object.values(copy), ...Object.values(type)]) {
        expect(text.trim()).not.toBe('');
      }
    }
  });
});
