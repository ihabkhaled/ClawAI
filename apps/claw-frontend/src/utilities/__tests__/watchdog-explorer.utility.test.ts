import { describe, expect, it } from 'vitest';

import {
  WATCHDOG_TABLE_FILTER_FIELDS,
  WATCHDOG_SEVERITY_ORDER,
} from '@/constants/watchdog-explorer.constants';
import { WatchdogFilterField } from '@/enums/watchdog-filter-field.enum';
import { WatchdogSortField } from '@/enums/watchdog-sort-field.enum';
import { WatchdogSortOrder } from '@/enums/watchdog-sort-order.enum';
import { WatchdogTableKind } from '@/enums/watchdog-table-kind.enum';
import {
  formatWatchdogEvidence,
  getWatchdogFacetLabel,
} from '@/utilities/watchdog-explorer-format.utility';
import {
  buildWatchdogListQuery,
  buildWatchdogQueryString,
  getWatchdogPageRange,
  hasWatchdogActiveFilters,
  toggleWatchdogFilterValue,
} from '@/utilities/watchdog-explorer-query.utility';
import {
  createWatchdogTableState,
  parseWatchdogTableState,
  writeWatchdogTableState,
} from '@/utilities/watchdog-explorer-url.utility';
import { getWatchdogSeverityPill } from '@/utilities/watchdog-severity-class.utility';

describe('watchdog explorer URL state', () => {
  it('round-trips a filtered view through the query string', () => {
    const state = {
      ...createWatchdogTableState(WatchdogTableKind.EVENTS),
      q: 'ssh',
      filters: {
        severity: ['high', 'critical'],
        domain: ['network'],
        source: [],
        kind: ['x'],
        state: [],
        verdict: [],
        status: [],
        outcome: [],
      },
      from: '2026-12-01',
      to: '2026-12-06',
      sort: WatchdogSortField.SEVERITY,
      order: WatchdogSortOrder.ASC,
      page: 3,
      pageSize: 50,
    };
    const params = new URLSearchParams();
    writeWatchdogTableState(params, WatchdogTableKind.EVENTS, state);
    expect(
      parseWatchdogTableState(new URLSearchParams(params.toString()), WatchdogTableKind.EVENTS),
    ).toEqual(state);
  });

  it('writes nothing for a default view and keeps the two tables apart', () => {
    const params = new URLSearchParams();
    writeWatchdogTableState(
      params,
      WatchdogTableKind.EVENTS,
      createWatchdogTableState(WatchdogTableKind.EVENTS),
    );
    expect(params.toString()).toBe('');
    params.set('hb_q', 'redis');
    expect(parseWatchdogTableState(params, WatchdogTableKind.EVENTS).q).toBe('');
    expect(parseWatchdogTableState(params, WatchdogTableKind.HISTORY).q).toBe('redis');
  });

  it('falls back to defaults for garbage in the URL', () => {
    const params = new URLSearchParams(
      'ev_page=-4&ev_size=7&ev_sort=evil&ev_from=yesterday&ev_order=sideways',
    );
    const state = parseWatchdogTableState(params, WatchdogTableKind.EVENTS);
    expect(state.page).toBe(1);
    expect(state.pageSize).toBe(25);
    expect(state.sort).toBe(WatchdogSortField.DETECTED_AT);
    expect(state.from).toBe('');
    expect(state.order).toBe(WatchdogSortOrder.DESC);
  });
});

describe('watchdog explorer API query', () => {
  it('builds the events query: comma lists, day bounds, no empty parts', () => {
    const state = {
      ...createWatchdogTableState(WatchdogTableKind.EVENTS),
      q: ' ssh ',
      filters: {
        severity: ['low', 'high'],
        domain: [],
        source: ['1.2.3.4'],
        kind: [],
        state: [],
        verdict: [],
        status: [],
        outcome: [],
      },
      from: '2026-12-01',
      to: '2026-12-02',
    };
    const query = buildWatchdogListQuery(
      state,
      WATCHDOG_TABLE_FILTER_FIELDS[WatchdogTableKind.EVENTS],
    );
    const params = new URLSearchParams(buildWatchdogQueryString(query));
    expect(params.get('q')).toBe('ssh');
    expect(params.get('severity')).toBe('low,high');
    expect(params.get('source')).toBe('1.2.3.4');
    expect(params.has('domain')).toBe(false);
    expect(params.get('from')).toBe('2026-12-01T00:00:00.000Z');
    expect(params.get('to')).toBe('2026-12-02T23:59:59.999Z');
    expect(params.get('sort')).toBe('detectedAt');
    expect(params.get('order')).toBe('desc');
    expect(params.get('page')).toBe('1');
    expect(params.get('pageSize')).toBe('25');
  });

  it('does not send the events-only filters to the history list', () => {
    const query = buildWatchdogListQuery(
      createWatchdogTableState(WatchdogTableKind.HISTORY),
      WATCHDOG_TABLE_FILTER_FIELDS[WatchdogTableKind.HISTORY],
    );
    expect(Object.keys(query)).toContain('state');
    expect(Object.keys(query)).not.toContain('source');
  });

  it('keeps one value for the filters the service takes one value for', () => {
    const { SOURCE, KIND, STATE } = WatchdogFilterField;
    for (const field of [SOURCE, KIND, STATE]) {
      expect(toggleWatchdogFilterValue(field, ['a'], 'b')).toEqual(['b']);
      expect(toggleWatchdogFilterValue(field, ['b'], 'b')).toEqual([]);
    }
    const events = parseWatchdogTableState(
      new URLSearchParams('ev_src=192.0.2.1%2C192.0.2.2&ev_kind=a%2Cb&ev_dom=log%2Cnginx'),
      WatchdogTableKind.EVENTS,
    );
    expect(events.filters.source).toEqual(['192.0.2.1']);
    expect(events.filters.kind).toEqual(['a']);
    expect(events.filters.domain).toEqual(['log', 'nginx']);
    const history = parseWatchdogTableState(
      new URLSearchParams('hb_state=active%2Cidle'),
      WatchdogTableKind.HISTORY,
    );
    expect(history.filters.state).toEqual(['active']);
  });

  it('detects active filters, toggles values and ranges pages', () => {
    const base = createWatchdogTableState(WatchdogTableKind.EVENTS);
    expect(hasWatchdogActiveFilters(base)).toBe(false);
    expect(hasWatchdogActiveFilters({ ...base, q: 'a' })).toBe(true);
    const { DOMAIN } = WatchdogFilterField;
    expect(toggleWatchdogFilterValue(DOMAIN, ['a'], 'b')).toEqual(['a', 'b']);
    expect(toggleWatchdogFilterValue(DOMAIN, ['a', 'b'], 'a')).toEqual(['b']);
    expect(getWatchdogPageRange(2, 25, 60)).toEqual({ from: 26, to: 50 });
    expect(getWatchdogPageRange(3, 25, 60)).toEqual({ from: 51, to: 60 });
    expect(getWatchdogPageRange(1, 25, 0)).toEqual({ from: 0, to: 0 });
  });
});

describe('watchdog evidence and severity helpers', () => {
  it('stringifies, truncates and survives circular data', () => {
    expect(formatWatchdogEvidence({ a: 1 })).toEqual({ text: '{\n  "a": 1\n}', truncated: false });
    expect(formatWatchdogEvidence('x'.repeat(30), 10)).toEqual({
      text: 'x'.repeat(10),
      truncated: true,
    });
    expect(formatWatchdogEvidence(null).text).toBe('');
    const circular: Record<string, unknown> = {};
    circular['self'] = circular;
    expect(formatWatchdogEvidence(circular).text).toBe('[object Object]');
  });

  it('maps the four classes and refuses to guess an unknown one', () => {
    expect(getWatchdogSeverityPill('LOW').labelKey).toBe('adminWatchdog.explorer.severity.low');
    expect(getWatchdogSeverityPill('critical').className).toContain('ring-2');
    expect(getWatchdogSeverityPill('high').className).toBe('');
    expect(getWatchdogSeverityPill('weird').labelKey).toBeNull();
  });
});

describe('watchdog domain facets include fail2ban and host', () => {
  it('labels the new domains and all four severity classes in the filter', () => {
    const t = (key: string): string =>
      ({
        'adminWatchdog.heartbeats.domains.FAIL2BAN': 'fail2ban bans',
        'adminWatchdog.heartbeats.domains.HOST': 'Host health',
        'adminWatchdog.explorer.severity.critical': 'Critical',
      })[key] ?? key;
    expect(getWatchdogFacetLabel(t, WatchdogFilterField.DOMAIN, 'fail2ban')).toBe('fail2ban bans');
    expect(getWatchdogFacetLabel(t, WatchdogFilterField.DOMAIN, 'host')).toBe('Host health');
    expect(getWatchdogFacetLabel(t, WatchdogFilterField.SEVERITY, 'critical')).toBe('Critical');
    expect(WATCHDOG_SEVERITY_ORDER).toEqual(['low', 'medium', 'high', 'critical']);
  });
});
