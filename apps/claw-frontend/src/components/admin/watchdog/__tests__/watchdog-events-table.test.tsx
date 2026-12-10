import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { WatchdogEventsTable } from '@/components/admin/watchdog/watchdog-events-table';
import { WatchdogFacetFilter } from '@/components/admin/watchdog/watchdog-facet-filter';
import { WATCHDOG_EVIDENCE_MAX_CHARS } from '@/constants/watchdog-explorer.constants';
import { WatchdogFilterField } from '@/enums/watchdog-filter-field.enum';
import { WatchdogSortField } from '@/enums/watchdog-sort-field.enum';

import { echoT, makeControls, makeEventsView, sampleEvent } from './watchdog-explorer.fixtures';

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

describe('WatchdogEventsTable', () => {
  it('renders the seven columns for a row and prints the severity word', () => {
    render(<WatchdogEventsTable view={makeEventsView()} t={echoT} />);
    const row = screen.getByTestId('watchdog-event-row');
    expect(within(row).getByText('adminWatchdog.explorer.severity.low')).toBeInTheDocument();
    expect(within(row).getByText('network')).toBeInTheDocument();
    expect(within(row).getByText('adminWatchdog.pages.verdict.attack')).toBeInTheDocument();
    expect(within(row).getByText('1.2.3.4')).toBeInTheDocument();
    expect(within(row).getByText('adminWatchdog.kinds.fail2ban-ban')).toBeInTheDocument();
    expect(within(row).getByText(sampleEvent.summary)).toBeInTheDocument();
  });

  it('gives every cell a data-label and switches to stacked cards on touch', () => {
    render(<WatchdogEventsTable view={makeEventsView()} t={echoT} />);
    const cells = within(screen.getByTestId('watchdog-event-row')).getAllByRole('cell');
    expect(cells).toHaveLength(7);
    for (const cell of cells) {
      expect(cell.getAttribute('data-label')).toMatch(
        /^adminWatchdog\.(explorer\.col|pages\.facet)\./,
      );
      expect(cell.className).toContain('touch:flex');
    }
    expect(screen.getByRole('table').className).toContain('touch:block');
    expect(screen.getByTestId('watchdog-event-row').className).toContain('touch:rounded-lg');
    expect(screen.getByTestId('watchdog-event-row').className).not.toContain('max-md:');
  });

  it('scrolls in its own box on a narrow screen with a mouse instead of being cut off', () => {
    render(<WatchdogEventsTable view={makeEventsView()} t={echoT} />);
    expect(screen.getByRole('table').parentElement?.className).toContain('overflow-x-auto');
    const cells = within(screen.getByTestId('watchdog-event-row')).getAllByRole('cell');
    const [source, kind, summary] = cells.slice(4);
    for (const [cell, width] of [
      [source, 'min-w-32'],
      [kind, 'min-w-36'],
      [summary, 'min-w-48'],
    ] as const) {
      // A column keeps room for whole words; the stacked card on touch does not need it.
      expect(cell?.className.split(' ')).toContain(width);
      expect(cell?.className.split(' ')).toContain('touch:min-w-0');
    }
  });

  it('sorts by clicking a header and reports aria-sort', async () => {
    const controls = makeControls({ setSort: vi.fn() });
    render(<WatchdogEventsTable view={makeEventsView({ controls })} t={echoT} />);
    const header = screen.getAllByRole('columnheader')[0] as HTMLElement;
    expect(header).toHaveAttribute('aria-sort', 'descending');
    await userEvent.click(within(header).getByRole('button'));
    expect(controls.setSort).toHaveBeenCalledWith(WatchdogSortField.DETECTED_AT);
  });

  it('expands to show evidence as plain text, never as markup', async () => {
    const toggleExpanded = vi.fn();
    const { rerender } = render(
      <WatchdogEventsTable view={makeEventsView({ toggleExpanded })} t={echoT} />,
    );
    const toggle = screen.getByRole('button', {
      name: 'adminWatchdog.explorer.table.showEvidence',
    });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(toggle);
    expect(toggleExpanded).toHaveBeenCalledWith('ev-1');

    rerender(<WatchdogEventsTable view={makeEventsView({ expandedId: 'ev-1' })} t={echoT} />);
    const evidence = screen.getByTestId('watchdog-event-evidence');
    expect(evidence.querySelector('script')).toBeNull();
    expect(evidence).toHaveTextContent('<script>alert(1)</script>');
    expect(
      screen.getByRole('button', { name: 'adminWatchdog.explorer.table.hideEvidence' }),
    ).toHaveAttribute('aria-expanded', 'true');
  });

  it('cuts huge evidence and says so', () => {
    const event = {
      ...sampleEvent,
      evidence: { blob: 'x'.repeat(WATCHDOG_EVIDENCE_MAX_CHARS * 3) },
    };
    render(
      <WatchdogEventsTable
        view={makeEventsView({ rows: [event], expandedId: 'ev-1' })}
        t={echoT}
      />,
    );
    const pre = screen.getByTestId('watchdog-event-evidence').querySelector('pre') as HTMLElement;
    expect(pre.textContent?.length).toBe(WATCHDOG_EVIDENCE_MAX_CHARS);
    expect(
      screen.getByText(
        `adminWatchdog.explorer.table.evidenceTruncated|${WATCHDOG_EVIDENCE_MAX_CHARS}`,
      ),
    ).toBeInTheDocument();
  });

  it('shows the empty state, the filtered-empty state and the error with retry', async () => {
    const { rerender } = render(
      <WatchdogEventsTable view={makeEventsView({ rows: [], total: 0 })} t={echoT} />,
    );
    expect(screen.getByText('adminWatchdog.explorer.table.empty')).toBeInTheDocument();

    rerender(
      <WatchdogEventsTable
        view={makeEventsView({
          rows: [],
          total: 0,
          controls: makeControls({ hasActiveFilters: true }),
        })}
        t={echoT}
      />,
    );
    expect(screen.getByText('adminWatchdog.explorer.table.emptyFiltered')).toBeInTheDocument();

    const retry = vi.fn();
    rerender(
      <WatchdogEventsTable
        view={makeEventsView({
          rows: [],
          isError: true,
          error: { messageKey: 'adminWatchdog.errors.forbidden', detail: '403 FORBIDDEN' },
          retry,
        })}
        t={echoT}
      />,
    );
    expect(screen.getByText('adminWatchdog.errors.forbidden')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(retry).toHaveBeenCalled();
  });

  it('keeps the rows on screen while the next page loads', () => {
    render(<WatchdogEventsTable view={makeEventsView({ isFetching: true })} t={echoT} />);
    expect(screen.getByTestId('watchdog-event-row')).toBeInTheDocument();
    expect(screen.getByText('adminWatchdog.explorer.table.updating')).toBeInTheDocument();
  });

  it('lists the toolbar filters with their counts and toggles a value', async () => {
    const controls = makeControls({ toggleFilter: vi.fn() });
    render(<WatchdogEventsTable view={makeEventsView({ controls })} t={echoT} />);
    const filter = screen.getByTestId('watchdog-filter-severity');
    await userEvent.click(within(filter).getByText('adminWatchdog.explorer.facet.severity'));
    expect(within(filter).getByText('3')).toBeInTheDocument();
    await userEvent.click(within(filter).getByLabelText('adminWatchdog.explorer.severity.high'));
    expect(controls.toggleFilter).toHaveBeenCalledWith(WatchdogFilterField.SEVERITY, 'high');
  });

  it('shows Clear filters only while a filter is active and calls it', async () => {
    const clear = vi.fn();
    const { rerender } = render(<WatchdogEventsTable view={makeEventsView()} t={echoT} />);
    expect(screen.queryByRole('button', { name: /table\.clear/ })).not.toBeInTheDocument();
    rerender(
      <WatchdogEventsTable
        view={makeEventsView({ controls: makeControls({ hasActiveFilters: true, clear }) })}
        t={echoT}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: /table\.clear/ }));
    expect(clear).toHaveBeenCalled();
  });

  it('pages: range text, previous/next and page size', async () => {
    const controls = makeControls({ setPage: vi.fn(), setPageSize: vi.fn() });
    render(
      <WatchdogEventsTable
        view={makeEventsView({ controls, page: 2, pageSize: 25, total: 60, totalPages: 3 })}
        t={echoT}
      />,
    );
    expect(screen.getByTestId('watchdog-range')).toHaveTextContent(
      'adminWatchdog.explorer.table.range|26|50|60',
    );
    await userEvent.click(screen.getByRole('button', { name: /table\.next/ }));
    expect(controls.setPage).toHaveBeenCalledWith(3);
    await userEvent.click(screen.getByRole('button', { name: /table\.previous/ }));
    expect(controls.setPage).toHaveBeenCalledWith(1);
    await userEvent.click(screen.getByRole('button', { name: '100' }));
    expect(controls.setPageSize).toHaveBeenCalledWith(100);
    expect(screen.getByRole('button', { name: '25' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('disables Previous on the first page and Next on the last', () => {
    render(<WatchdogEventsTable view={makeEventsView()} t={echoT} />);
    expect(screen.getByRole('button', { name: /table\.previous/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /table\.next/ })).toBeDisabled();
  });
});

describe('WatchdogFacetFilter', () => {
  it('offers no checkbox for a blank value', () => {
    render(
      <WatchdogFacetFilter
        field={WatchdogFilterField.KIND}
        values={[
          { value: '', count: 3 },
          { value: 'path-sweep', count: 1 },
        ]}
        selected={[]}
        labelOf={(value) => value}
        onToggle={vi.fn()}
        t={echoT}
      />,
    );
    expect(screen.getAllByRole('checkbox', { hidden: true })).toHaveLength(1);
  });
});
