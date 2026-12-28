import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { WatchdogAlertDetail } from '@/components/admin/watchdog/watchdog-alert-detail';
import { WatchdogAlertRow } from '@/components/admin/watchdog/watchdog-alert-row';
import { WatchdogDomain } from '@/enums/watchdog-domain.enum';
import { WatchdogSeverity } from '@/enums/watchdog-severity.enum';
import { WATCHDOG_PAGES_TRANSLATIONS } from '@/lib/i18n/locales/watchdog-pages-translations';
import type { TranslateFunction } from '@/types/i18n.types';
import type { WatchdogAlert } from '@/types/security-watchdog.types';
import { normaliseWatchdogAlert } from '@/utilities/watchdog-alert-normalise.utility';

const t: TranslateFunction = (key, params) => (params ? `${key}|${JSON.stringify(params)}` : key);
const LABEL = 'adminWatchdog.pages.alerts.ownWork|{"actor":"claude"}';
const ALERT: WatchdogAlert = {
  id: 'a1',
  domain: WatchdogDomain.CERT,
  severity: WatchdogSeverity.HIGH,
  explanation: 'x',
  createdAt: '2026-12-29T08:00:00.000Z',
};

function renderRow(alert: WatchdogAlert): void {
  render(
    <WatchdogAlertRow
      alert={alert}
      onAcknowledge={vi.fn()}
      isAcknowledging={false}
      disabled={false}
      t={t}
    />,
  );
}

describe('own work badge', () => {
  it('shows on a list row, keeping the actor through normalising', () => {
    renderRow(normaliseWatchdogAlert({ ...ALERT, ownWorkActor: 'claude' }));
    expect(screen.getByTestId('watchdog-own-work')).toHaveTextContent(LABEL);
  });

  it('shows in the detail panel', () => {
    render(<WatchdogAlertDetail alert={{ ...ALERT, ownWorkActor: 'claude' }} id="p" t={t} />);
    expect(screen.getByTestId('watchdog-own-work')).toHaveTextContent(LABEL);
  });

  it('is absent on an alert without an actor', () => {
    renderRow(ALERT);
    expect(screen.queryByTestId('watchdog-own-work')).not.toBeInTheDocument();
  });

  it('names the actor in every locale', () => {
    const locales = Object.values(WATCHDOG_PAGES_TRANSLATIONS);
    expect(locales).toHaveLength(13);
    for (const locale of locales) {
      expect(locale.alerts.ownWork).toContain('{actor}');
    }
  });
});
