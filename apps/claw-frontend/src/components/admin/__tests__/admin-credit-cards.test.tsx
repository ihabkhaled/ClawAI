import type { PaygWalletSnapshot } from '@claw/shared-types';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { AdminCreditWalletCard } from '@/components/admin/credit/admin-credit-wallet-card';
import { CreditAdjustmentCard } from '@/components/admin/credit/credit-adjustment-card';
import type { UseCreditAdjustmentFormReturn } from '@/types/credit-hook.types';

const t = (key: string): string => key;

function makeForm(
  overrides: Partial<UseCreditAdjustmentFormReturn> = {},
): UseCreditAdjustmentFormReturn {
  return {
    state: { userId: '', amountMajor: '', reason: '' },
    setField: vi.fn(),
    fieldErrors: {},
    buildRequest: vi.fn(() => null),
    reset: vi.fn(),
    ...overrides,
  };
}

describe('CreditAdjustmentCard', () => {
  it('submits through the form handler', async () => {
    const onSubmit = vi.fn();
    render(
      <CreditAdjustmentCard
        form={makeForm()}
        isPending={false}
        error={null}
        onSubmit={onSubmit}
        t={t}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'adminCredit.form.submit' }));

    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('reports typed values per field', async () => {
    const form = makeForm();
    render(
      <CreditAdjustmentCard form={form} isPending={false} error={null} onSubmit={vi.fn()} t={t} />,
    );

    await userEvent.type(screen.getByLabelText('adminCredit.form.amount'), '5');

    expect(form.setField).toHaveBeenCalledWith('amountMajor', '5');
  });

  it('shows field errors and the request error, and disables the button while pending', () => {
    render(
      <CreditAdjustmentCard
        form={makeForm({ fieldErrors: { reason: 'Give a reason' } })}
        isPending
        error="Refused"
        onSubmit={vi.fn()}
        t={t}
      />,
    );

    expect(screen.getByText('Give a reason')).toBeInTheDocument();
    expect(screen.getByText('Refused')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'adminCredit.form.submitting' })).toBeDisabled();
  });
});

describe('AdminCreditWalletCard', () => {
  const wallet = {
    grantMicroUsd: 0,
    purchasedMicroUsd: 50_000_000,
    reservedMicroUsd: 0,
    availableMicroUsd: 50_000_000,
  } as PaygWalletSnapshot;

  it('asks for an adjustment while no wallet was looked up', () => {
    render(<AdminCreditWalletCard wallet={null} userId={null} locale="en" t={t} />);

    expect(screen.getByText('adminCredit.wallet.empty')).toBeInTheDocument();
  });

  it('shows the looked-up balance of the named user', () => {
    render(<AdminCreditWalletCard wallet={wallet} userId="user-1" locale="en" t={t} />);

    expect(screen.getByText('user-1')).toBeInTheDocument();
    expect(screen.getAllByText('$50.00').length).toBeGreaterThan(0);
  });
});
