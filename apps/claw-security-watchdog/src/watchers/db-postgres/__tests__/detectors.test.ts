import { describe, expect, it } from 'vitest';

import {
  detectConnectionSpike,
  detectRepeatedAuthFailures,
  pushBounded,
  trackWindowedEvent,
} from '../detectors';
import {
  matchInjectionShapedQuery,
  matchSensitiveIdentifiers,
  severityForInjectionMatches,
} from '../patterns';
import type { ConnectionSpikeThresholds } from '../types';

const SPIKE_THRESHOLDS: ConnectionSpikeThresholds = {
  minBaselineSamples: 3,
  spikeMultiplier: 2.5,
  minAbsoluteJump: 5,
  historySize: 20,
};

describe('detectConnectionSpike (connection-spike)', () => {
  it('never flags before a baseline of minBaselineSamples exists', () => {
    expect(detectConnectionSpike([10, 10], 50, SPIKE_THRESHOLDS)).toBe(false);
  });

  it('does not flag a current count below the absolute floor, even with a tiny baseline', () => {
    expect(detectConnectionSpike([0, 0, 0], 2, SPIKE_THRESHOLDS)).toBe(false);
  });

  it('flags once current is at least spikeMultiplier times the rolling average', () => {
    // average = 10, multiplier 2.5 -> threshold 25
    expect(detectConnectionSpike([10, 10, 10], 25, SPIKE_THRESHOLDS)).toBe(true);
  });

  it('does not flag a current count just under the multiplier threshold', () => {
    expect(detectConnectionSpike([10, 10, 10], 24, SPIKE_THRESHOLDS)).toBe(false);
  });

  it('does not flag normal, steady connection counts', () => {
    expect(detectConnectionSpike([8, 9, 10, 11], 12, SPIKE_THRESHOLDS)).toBe(false);
  });
});

describe('pushBounded', () => {
  it('appends while under the max size', () => {
    expect(pushBounded([1, 2], 3, 5)).toEqual([1, 2, 3]);
  });

  it('trims from the front once over the max size', () => {
    expect(pushBounded([1, 2, 3], 4, 3)).toEqual([2, 3, 4]);
  });
});

describe('trackWindowedEvent (repeated-auth-failure windowing)', () => {
  const now = new Date('2026-01-01T00:10:00.000Z');

  it('keeps timestamps within the window', () => {
    const history = [new Date('2026-01-01T00:09:00.000Z')]; // 60s ago
    const result = trackWindowedEvent(history, now, now, 5 * 60_000);
    expect(result).toHaveLength(2);
  });

  it('prunes timestamps older than the window', () => {
    const history = [new Date('2026-01-01T00:00:00.000Z')]; // 10 minutes ago, window is 5 min
    const result = trackWindowedEvent(history, now, now, 5 * 60_000);
    expect(result).toHaveLength(1);
    expect(result[0]).toEqual(now);
  });
});

describe('detectRepeatedAuthFailures', () => {
  it('does not trigger below the threshold', () => {
    expect(detectRepeatedAuthFailures(4, 5)).toBe(false);
  });

  it('triggers once the count reaches the threshold', () => {
    expect(detectRepeatedAuthFailures(5, 5)).toBe(true);
  });

  it('triggers above the threshold', () => {
    expect(detectRepeatedAuthFailures(9, 5)).toBe(true);
  });
});

describe('matchInjectionShapedQuery (injection-shaped-query-pattern)', () => {
  it('flags a classic tautology', () => {
    expect(matchInjectionShapedQuery('SELECT * FROM users WHERE id = $1 OR 1=1')).toContain(
      'tautology-or-1-1',
    );
  });

  it('flags a quoted always-true condition', () => {
    expect(matchInjectionShapedQuery("SELECT * FROM users WHERE name = '' OR 'a'='a'")).toContain(
      'always-true-quote',
    );
  });

  it('flags a UNION SELECT', () => {
    expect(
      matchInjectionShapedQuery(
        'SELECT id FROM users WHERE id = $1 UNION SELECT password FROM users',
      ),
    ).toContain('union-select');
  });

  it('flags a stacked statement', () => {
    expect(matchInjectionShapedQuery('SELECT 1; DROP TABLE users')).toContain('stacked-statement');
  });

  it('flags pg_catalog probing', () => {
    expect(matchInjectionShapedQuery('SELECT * FROM pg_catalog.pg_shadow')).toContain(
      'pg-catalog-probe',
    );
  });

  it('flags information_schema probing', () => {
    expect(matchInjectionShapedQuery('SELECT table_name FROM information_schema.tables')).toContain(
      'pg-catalog-probe',
    );
  });

  it('flags a trailing SQL comment used to truncate a query', () => {
    expect(matchInjectionShapedQuery("SELECT * FROM users WHERE name = 'admin'--")).toContain(
      'comment-injection',
    );
  });

  it('returns no matches for an ordinary parameterized query', () => {
    expect(matchInjectionShapedQuery('SELECT id, email FROM users WHERE id = $1')).toEqual([]);
  });
});

describe('severityForInjectionMatches', () => {
  it('escalates to confirmed-threat when any confirmed-threat pattern matched', () => {
    expect(severityForInjectionMatches(['pg-catalog-probe', 'union-select'])).toBe(
      'confirmed-threat',
    );
  });

  it('stays suspicious when only lower-severity patterns matched', () => {
    expect(severityForInjectionMatches(['pg-catalog-probe', 'comment-injection'])).toBe(
      'suspicious',
    );
  });

  it('defaults to suspicious for an empty or unknown match list', () => {
    expect(severityForInjectionMatches([])).toBe('suspicious');
  });
});

describe('matchSensitiveIdentifiers (sensitive-table-access name matching)', () => {
  it('matches common sensitive column/table name patterns, case-insensitively', () => {
    expect(
      matchSensitiveIdentifiers([
        'PasswordHash',
        'api_secret',
        'auth_token',
        'credit_card',
        'ssn',
        'iban_number',
      ]),
    ).toEqual(['PasswordHash', 'api_secret', 'auth_token', 'credit_card', 'ssn', 'iban_number']);
  });

  it('does not match unrelated identifier names', () => {
    expect(matchSensitiveIdentifiers(['id', 'created_at', 'display_name', 'email'])).toEqual([]);
  });

  it('only returns the identifiers that actually match, from a mixed list', () => {
    expect(matchSensitiveIdentifiers(['id', 'password_hash', 'display_name'])).toEqual([
      'password_hash',
    ]);
  });
});
