import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { BillingIntervalToggle } from '@/components/billing/billing-interval-toggle';
import { BILLING_INTERVAL_ORDER } from '@/constants/billing.constants';
import { BillingInterval } from '@/enums/billing.enum';

describe('BillingIntervalToggle on a narrow phone', () => {
  // Four long labels in one row were 3 px wider than a 390 px screen in German.
  it('lays the periods out in two columns and lets a long label wrap', () => {
    render(
      <BillingIntervalToggle value={BillingInterval.MONTHLY} onChange={vi.fn()} t={(key) => key} />,
    );

    const group = screen.getByRole('group');
    expect(group).toHaveClass('inline-grid', 'grid-cols-2', 'max-w-full', 'sm:inline-flex');

    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(BILLING_INTERVAL_ORDER.length);
    for (const button of buttons) {
      expect(button).toHaveClass('whitespace-normal', 'min-w-0', 'h-auto');
      expect(button).not.toHaveClass('whitespace-nowrap');
    }
  });
});
