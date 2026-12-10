import { beforeEach, describe, expect, it, vi } from 'vitest';

import { WatchdogTableKind } from '@/enums/watchdog-table-kind.enum';
import {
  applyWatchdogFilterQuery,
  captureWatchdogFilterQuery,
  readWatchdogSavedFilters,
  writeWatchdogSavedFilters,
} from '@/utilities/watchdog-saved-filter.utility';

const KEY = 'claw.watchdog.savedFilters.v1.al';

beforeEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe('saved watchdog filters', () => {
  it('captures filters and the noise view, without paging or other tables', () => {
    const params = new URLSearchParams('al_sev=high&al_q=x&al_page=3&al_size=50&noise=only&ev_q=y');
    expect(captureWatchdogFilterQuery(params, WatchdogTableKind.ALERTS)).toBe(
      'al_q=x&al_sev=high&noise=only',
    );
    expect(captureWatchdogFilterQuery(params, WatchdogTableKind.EVENTS)).toBe('ev_q=y');
  });

  it('replaces the filters, goes to page one and keeps the page size and other parameters', () => {
    const params = new URLSearchParams('al_q=old&al_page=4&al_size=50&noise=only&ev_q=y');
    applyWatchdogFilterQuery(params, WatchdogTableKind.ALERTS, 'al_sev=high');
    expect(Object.fromEntries(params)).toEqual({ al_sev: 'high', al_size: '50', ev_q: 'y' });
  });

  it('ignores anything a hand-edited query adds', () => {
    const params = new URLSearchParams();
    applyWatchdogFilterQuery(params, WatchdogTableKind.EVENTS, 'ev_sort=nope&report=7d&ev_q=a');
    expect(params.toString()).toBe('ev_q=a');
  });

  it('round-trips per table and drops unreadable entries', () => {
    const items = [{ name: 'mine', query: 'al_q=x' }];
    expect(writeWatchdogSavedFilters(WatchdogTableKind.ALERTS, items)).toBe(true);
    expect(readWatchdogSavedFilters(WatchdogTableKind.ALERTS)).toEqual(items);
    expect(readWatchdogSavedFilters(WatchdogTableKind.EVENTS)).toEqual([]);
    window.localStorage.setItem(KEY, JSON.stringify([null, 5, { name: '' }, ...items]));
    expect(readWatchdogSavedFilters(WatchdogTableKind.ALERTS)).toEqual(items);
    window.localStorage.setItem(KEY, '{broken');
    expect(readWatchdogSavedFilters(WatchdogTableKind.ALERTS)).toEqual([]);
    window.localStorage.setItem(KEY, '{"name":"x"}');
    expect(readWatchdogSavedFilters(WatchdogTableKind.ALERTS)).toEqual([]);
  });

  it('says when the browser refuses to store', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    expect(writeWatchdogSavedFilters(WatchdogTableKind.ALERTS, [])).toBe(false);
  });
});
