import { describe, expect, it } from 'vitest';

import { WatchdogTableKind } from '@/enums/watchdog-table-kind.enum';
import {
  buildWatchdogTableQuery,
  capWatchdogSearchTerms,
} from '@/utilities/watchdog-explorer-query.utility';
import {
  createWatchdogTableState,
  parseWatchdogTableState,
} from '@/utilities/watchdog-explorer-url.utility';

const ten = 'a b c d e f g h i j';

describe('watchdog query limits the service enforces', () => {
  it('never asks past page 10000', () => {
    const params = new URLSearchParams('ev_page=99999');
    expect(parseWatchdogTableState(params, WatchdogTableKind.EVENTS).page).toBe(10_000);
  });

  it.each([
    [ten, ten],
    [`${ten} k l`, ten],
    [
      '"one two three four five six" b c d e f g h i j k',
      '"one two three four five six" b c d e f g h i j',
    ],
    ['-kind:"a b" b c d e f g h i j k', '-kind:"a b" b c d e f g h i j'],
    [`"" ${ten}`, `"" ${ten}`],
  ])('keeps at most ten terms of %s', (typed, sent) => {
    expect(capWatchdogSearchTerms(typed)).toBe(sent);
  });

  it('caps the search a table sends', () => {
    const state = { ...createWatchdogTableState(WatchdogTableKind.EVENTS), q: `${ten} k` };
    expect(buildWatchdogTableQuery(WatchdogTableKind.EVENTS, state)['q']).toBe(ten);
  });
});
