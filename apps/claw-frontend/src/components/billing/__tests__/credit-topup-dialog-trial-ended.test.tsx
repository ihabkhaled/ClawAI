import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { CreditTopupDialog } from '@/components/billing/credit-topup-dialog';
import { CREDIT_TOPUP_DEFAULT_GATEWAY } from '@/constants/credit.constants';

vi.mock('@/components/billing/credit-package-picker', () => ({ CreditPackagePicker: () => null }));
vi.mock('@/components/billing/gateway-select', () => ({ GatewaySelect: () => null }));
// The notice has its own tests; here only its place on the screen matters.
vi.mock('@/components/billing/portal-pricing-stage-notice', () => ({
  PortalPricingStageNotice: () => <aside data-testid="pricing-stage-notice" />,
}));

const renderDialog = (isTrialEnded: boolean): void => {
  render(
    <CreditTopupDialog
      open
      onOpenChange={vi.fn()}
      packages={[]}
      isPackagesLoading={false}
      isPackagesError={false}
      selectedPackageId={null}
      onSelectPackage={vi.fn()}
      gateway={CREDIT_TOPUP_DEFAULT_GATEWAY}
      gateways={[]}
      onGatewayChange={vi.fn()}
      onConfirm={vi.fn()}
      isConfirming={false}
      errorMessage={null}
      isTrialEnded={isTrialEnded}
      t={(key) => key}
      locale="en"
    />,
  );
};

describe('CreditTopupDialog after a trial', () => {
  it('warns an account past its trial before it buys credit', () => {
    renderDialog(true);
    expect(screen.getByText('billing.credit.trialEnded')).toBeInTheDocument();
  });

  it('says prices are still being tuned before anyone buys', () => {
    renderDialog(false);
    expect(screen.getByTestId('pricing-stage-notice')).toBeInTheDocument();
  });

  it('says nothing to everyone else', () => {
    renderDialog(false);
    expect(screen.queryByText('billing.credit.trialEnded')).not.toBeInTheDocument();
  });
});
