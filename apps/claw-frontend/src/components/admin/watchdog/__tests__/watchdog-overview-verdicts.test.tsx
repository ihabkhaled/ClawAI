import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { WatchdogOverviewVerdicts } from '@/components/admin/watchdog/watchdog-overview-verdicts';
import { WatchdogVerdict } from '@/enums/watchdog-verdict.enum';
import { WATCHDOG_PAGES_TRANSLATIONS } from '@/lib/i18n/locales/watchdog-pages-translations';
import type { WatchdogOverviewController } from '@/types/watchdog-explorer.types';

import { echoT } from './watchdog-explorer.fixtures';

const overview = {
  verdicts: {
    items: [{ verdict: WatchdogVerdict.INCIDENT, count: 5, href: '/events' }],
    isLoading: false,
    isError: false,
    error: null,
    retry: () => undefined,
  },
} as unknown as WatchdogOverviewController;

describe('WatchdogOverviewVerdicts', () => {
  it('keeps the visible words apart, so voice control can say what is on the tile', () => {
    render(<WatchdogOverviewVerdicts overview={overview} t={echoT} />);
    expect(screen.getByRole('link').textContent).toBe('adminWatchdog.pages.verdict.incident 5');
  });

  it.each(Object.entries(WATCHDOG_PAGES_TRANSLATIONS))(
    '%s: the tile name starts with the verdict and the count, as the tile shows them',
    (_, translation) => {
      expect(translation.overview.verdictLink).toMatch(/^\{verdict\}[\s:：]+\{count\}/u);
    },
  );
});
