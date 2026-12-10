import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { WatchdogInsightsPanel } from '@/components/admin/watchdog/watchdog-insights-panel';
import { WatchdogFilterField } from '@/enums/watchdog-filter-field.enum';
import { WatchdogInsightsWindow } from '@/enums/watchdog-insights-window.enum';

import { echoT, makeInsightsView } from './watchdog-explorer.fixtures';

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

describe('WatchdogInsightsPanel', () => {
  it('shows totals, a described chart with one bar per bucket, and the anomaly badge', async () => {
    render(<WatchdogInsightsPanel insights={makeInsightsView()} t={echoT} />);
    expect(screen.getByTestId('watchdog-insights-total')).toHaveTextContent('4');
    // The chart is a lazy chunk, so it arrives after the numbers.
    expect(await screen.findByTestId('watchdog-insights-chart')).toHaveAttribute(
      'aria-label',
      'adminWatchdog.explorer.insights.chartLabel|4|2',
    );
    expect(screen.getAllByTestId('watchdog-insights-bar')).toHaveLength(2);
    expect(screen.getByTestId('watchdog-insights-anomalies')).toHaveTextContent('3');
  });

  it('switches the window', async () => {
    const setWindow = vi.fn();
    render(<WatchdogInsightsPanel insights={makeInsightsView({ setWindow })} t={echoT} />);
    expect(
      screen.getByRole('button', { name: 'adminWatchdog.explorer.insights.h24' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(
      screen.getByRole('button', { name: 'adminWatchdog.explorer.insights.d7' }),
    );
    expect(setWindow).toHaveBeenCalledWith(WatchdogInsightsWindow.DAYS_7);
  });

  it('applies a top source and a top kind as filters', async () => {
    const applyFilter = vi.fn();
    render(<WatchdogInsightsPanel insights={makeInsightsView({ applyFilter })} t={echoT} />);
    await userEvent.click(
      screen.getByRole('button', { name: 'adminWatchdog.explorer.insights.filterBy|1.2.3.4' }),
    );
    expect(applyFilter).toHaveBeenCalledWith(WatchdogFilterField.SOURCE, '1.2.3.4');
    await userEvent.click(
      screen.getByRole('button', {
        name: 'adminWatchdog.explorer.insights.filterBy|adminWatchdog.kinds.fail2ban-ban',
      }),
    );
    expect(applyFilter).toHaveBeenCalledWith(WatchdogFilterField.KIND, 'fail2ban-ban');
  });

  it('shows loading and error states', async () => {
    const retry = vi.fn();
    const { rerender } = render(
      <WatchdogInsightsPanel
        insights={makeInsightsView({ data: null, isLoading: true })}
        t={echoT}
      />,
    );
    expect(screen.getByText('adminWatchdog.explorer.insights.loading')).toBeInTheDocument();
    rerender(
      <WatchdogInsightsPanel
        insights={makeInsightsView({ data: null, isError: true, retry })}
        t={echoT}
      />,
    );
    expect(screen.getByText('adminWatchdog.explorer.insights.loadFailed')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(retry).toHaveBeenCalled();
  });
});
