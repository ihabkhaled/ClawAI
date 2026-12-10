import { describe, expect, it } from 'vitest';

import { WatchdogSuppressionStatus } from '@/enums/watchdog-suppression-status.enum';
import type { WatchdogSuppression } from '@/types/watchdog-triage.types';
import {
  getWatchdogSuppressionStatus,
  toWatchdogNewSuppression,
} from '@/utilities/watchdog-triage.utility';

const NOW = Date.parse('2026-12-10T00:00:00.000Z');
const rule: WatchdogSuppression = {
  id: 's1',
  kind: 'path-sweep',
  source: null,
  pathPrefix: null,
  reason: 'our scanner',
  authorId: 'admin-1',
  createdAt: '2026-12-01T00:00:00.000Z',
  expiresAt: '2026-12-20T00:00:00.000Z',
  revokedAt: null,
  hits: 0,
};
const draft = { kind: ' path-sweep ', source: '', pathPrefix: ' /x ', reason: 'why', days: '30' };

describe('watchdog triage utilities', () => {
  it('tells active, expired and revoked rules apart', () => {
    expect(getWatchdogSuppressionStatus(rule, NOW)).toBe(WatchdogSuppressionStatus.ACTIVE);
    expect(
      getWatchdogSuppressionStatus({ ...rule, expiresAt: '2026-12-09T00:00:00.000Z' }, NOW),
    ).toBe(WatchdogSuppressionStatus.EXPIRED);
    expect(getWatchdogSuppressionStatus({ ...rule, revokedAt: rule.createdAt }, NOW)).toBe(
      WatchdogSuppressionStatus.REVOKED,
    );
  });

  it('accepts joined kinds', () => {
    expect(
      toWatchdogNewSuppression({ ...draft, kind: 'attack-signature+path_sweep' }),
    ).not.toBeNull();
  });

  it('trims the draft and leaves empty scope fields out', () => {
    expect(toWatchdogNewSuppression(draft)).toEqual({
      kind: 'path-sweep',
      pathPrefix: '/x',
      reason: 'why',
      days: 30,
    });
  });

  it.each([
    { kind: ' ' },
    { reason: '' },
    { days: '0' },
    { days: '91' },
    { days: '1.5' },
    { days: '' },
    { kind: 'Path-Sweep' },
    { kind: 'path sweep' },
    { kind: '-path' },
    { kind: 'a'.repeat(101) },
    { pathPrefix: 'wp-admin' },
  ])('refuses a draft the service would reject %o', (change) => {
    expect(toWatchdogNewSuppression({ ...draft, ...change })).toBeNull();
  });
});
