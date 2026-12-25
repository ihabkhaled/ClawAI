// Dates and money on a bought-credit card follow the app language, not the browser's.
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { TopupRefundCard } from '@/components/admin/refunds/topup-refund-card';
import type { AdminTopupTransaction } from '@/types';
import { formatMinorAmount } from '@/utilities';

const capturedAt = '2026-12-20T10:00:00.000Z';
const transaction: AdminTopupTransaction = {
  id: 'topup-1',
  userId: 'user-1',
  gateway: 'PAYPAL',
  currency: 'USD',
  paidAmountMinor: 500,
  refundedAmountMinor: 0,
  pendingAmountMinor: 0,
  unspentAmountMinor: 500,
  refundableAmountMinor: 500,
  remainingAmountMinor: 500,
  automaticRefund: null,
  capturedAt,
};

describe('TopupRefundCard in the app language', () => {
  it.each(['de', 'ar'])('%s writes its own date and money', (locale) => {
    const { container } = render(
      <TopupRefundCard transaction={transaction} locale={locale} t={(key) => key} />,
    );

    expect(container.textContent).toContain(new Date(capturedAt).toLocaleString(locale));
    expect(container.textContent).toContain(formatMinorAmount(500, 'USD', locale));
  });
});
