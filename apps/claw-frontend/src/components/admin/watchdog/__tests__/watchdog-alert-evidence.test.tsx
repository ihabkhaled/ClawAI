import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { WatchdogAlertEvidence } from '@/components/admin/watchdog/watchdog-alert-evidence';
import { Locale } from '@/enums/locale.enum';
import { WatchdogEvidenceReason } from '@/enums/watchdog-evidence-reason.enum';
import { WatchdogEvidenceState } from '@/enums/watchdog-evidence-state.enum';
import { WATCHDOG_ATTACK_TRANSLATIONS } from '@/lib/i18n/locales/watchdog-attack-translations';
import type { TranslateFunction } from '@/types/i18n.types';
import type { WatchdogLogEvidence } from '@/types/watchdog-attack.types';
import { normaliseWatchdogAlertDetail } from '@/utilities/watchdog-alert-normalise.utility';

const t: TranslateFunction = (key, params) => (params ? `${key}|${JSON.stringify(params)}` : key);
const KEY = 'adminWatchdog.attack.logs';

function wire(logEvidence: unknown): WatchdogLogEvidence | null | undefined {
  return normaliseWatchdogAlertDetail({ alert: { id: 'a1' }, logEvidence }).logEvidence;
}

function show(logEvidence: unknown): void {
  render(<WatchdogAlertEvidence logEvidence={wire(logEvidence)} t={t} />);
}

const ROW = {
  time: '2026-12-29T10:00:02.000Z',
  service: 'nginx',
  level: 'WARN',
  match: 'source-address',
  status: 404,
  method: 'GET',
  route: '/<img src=x>\u001b[31m',
  ip: '203.0.113.7',
  username: 'mallory',
  userId: 'u-1',
};

describe('WatchdogAlertEvidence', () => {
  it('renders nothing for a service that sends no log evidence', () => {
    show(undefined);
    expect(screen.queryByTestId('watchdog-alert-evidence')).not.toBeInTheDocument();
  });

  it('shows who, address, method, path, status and time, grouped per source', () => {
    show({
      state: 'collected',
      rows: [ROW, { ...ROW, service: 'auth-service', match: 'request-id' }],
    });
    const groups = screen.getAllByTestId('watchdog-evidence-source');
    expect(groups.map((group) => within(group).getByRole('heading').textContent)).toEqual([
      'nginx',
      'auth-service',
    ]);
    const first = within(groups[0] as HTMLElement);
    for (const value of ['mallory · u-1', '203.0.113.7', 'GET', '404']) {
      expect(first.getByText(value)).toHaveAttribute('dir', 'ltr');
    }
    expect(first.getByText(ROW.route, { normalizer: (text) => text })).toBeInTheDocument();
    expect(first.getByText(/2026/)).toBeInTheDocument();
    expect(first.getByText(`${KEY}.match.sourceAddress`)).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();
    expect(screen.getByText(`${KEY}.forged`)).toBeInTheDocument();
  });

  it('shows a database statement shape and error code', () => {
    show({
      state: 'collected',
      rows: [
        {
          time: ROW.time,
          service: 'pg-auth',
          level: 'ERROR',
          match: 'service-error',
          code: '42501',
          statement: { verb: 'SELECT', tables: ['users', 'sessions'] },
        },
      ],
    });
    expect(screen.getByText('SELECT users, sessions')).toBeInTheDocument();
    expect(screen.getByText('42501')).toBeInTheDocument();
    expect(screen.queryByText(`${KEY}.ip`)).not.toBeInTheDocument();
  });

  it.each([
    ['not-taken', null, 'notTaken'],
    ['pending', null, 'collecting'],
    ['collecting', null, 'collecting'],
    ['collected', null, 'empty'],
    ['partial', 'timeout', 'partial'],
    ['unavailable', 'not-configured', 'unavailable'],
    ['skipped', 'hourly-cap', 'skipped'],
    ['something-new', null, 'unavailable'],
  ])('says what the %s state means', (state, reason, key) => {
    show({ state, reason, rows: [] });
    expect(screen.getByText(`${KEY}.state.${key}`)).toBeInTheDocument();
  });

  it.each([
    ['not-configured', 'notConfigured'],
    ['service-unreachable', 'serviceUnreachable'],
    ['timeout', 'timeout'],
    ['bad-response', 'badResponse'],
    ['hourly-cap', 'hourlyCap'],
    ['too-old', 'tooOld'],
    ['store-error', 'storeError'],
  ])('says why: %s', (reason, key) => {
    show({ state: 'unavailable', reason, rows: [] });
    expect(screen.getByText(`${KEY}.reason.${key}`)).toBeInTheDocument();
  });

  it('says when lines were cut, and drops rows without a time or source', () => {
    show({ state: 'partial', truncated: true, rows: [ROW, { level: 'WARN' }, null] });
    expect(screen.getByText(`${KEY}.truncated`)).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });

  it('knows every state and reason the service sends', () => {
    expect(Object.values(WatchdogEvidenceState)).toHaveLength(7);
    expect(Object.values(WatchdogEvidenceReason)).toHaveLength(7);
  });

  it('is translated in all 13 locales', () => {
    const english = WATCHDOG_ATTACK_TRANSLATIONS[Locale.EN].logs;
    const locales = Object.entries(WATCHDOG_ATTACK_TRANSLATIONS);
    expect(locales).toHaveLength(13);
    for (const [locale, { logs }] of locales) {
      expect(Object.keys(logs.state)).toEqual(Object.keys(english.state));
      expect(Object.keys(logs.reason)).toEqual(Object.keys(english.reason));
      if (locale !== Locale.EN) {
        expect(logs.state.empty).not.toBe(english.state.empty);
      }
    }
  });
});
