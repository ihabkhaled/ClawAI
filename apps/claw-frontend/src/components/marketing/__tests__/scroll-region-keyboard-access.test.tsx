import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LiveIntelligenceWaysTable } from '@/components/marketing/live-intelligence/live-intelligence-ways-table';

/**
 * axe `scrollable-region-focusable`: a box that scrolls must be reachable from the keyboard.
 * Chrome focuses scrollers by itself; Safari does not. jsdom has no layout, so the sizes are given.
 */
function layout(contentWidth: number, boxWidth: number): void {
  vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(contentWidth);
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(boxWidth);
}

function renderTable(): HTMLElement {
  render(
    <LiveIntelligenceWaysTable
      caption="two ways compared"
      aspect="aspect"
      live="live"
      summary="summary"
      rows={[{ label: 'row', live: 'a', summary: 'b' }]}
    />,
  );
  return screen.getByRole('region', { name: 'two ways compared' });
}

describe('public scroll regions', () => {
  afterEach(() => vi.restoreAllMocks());

  it('is a named tab stop while the table is wider than its box', () => {
    layout(672, 358);

    expect(renderTable()).toHaveAttribute('tabindex', '0');
  });

  it('stays out of the tab order when everything fits', () => {
    layout(672, 672);

    expect(renderTable()).not.toHaveAttribute('tabindex');
  });
});
