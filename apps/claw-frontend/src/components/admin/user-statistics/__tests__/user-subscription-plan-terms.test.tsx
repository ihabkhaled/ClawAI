import type { AdminUserPlanOverview } from '@claw/shared-types';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { UserSubscriptionPlanDetails } from '@/components/admin/user-statistics/user-subscription-plan-details';

const overview: AdminUserPlanOverview = {
  userId: 'u1',
  generatedAt: '2026-12-25T00:00:00.000Z',
  plan: null,
  assignment: null,
  trial: null,
};
const t = (key: string): string => key;

describe('UserSubscriptionPlanDetails price version', () => {
  it('shows nothing about it while auth does not send it', () => {
    render(<UserSubscriptionPlanDetails locale="en" planOverview={overview} t={t} />);

    expect(screen.queryByText('admin.userPlanTermsVersion')).not.toBeInTheDocument();
  });

  it('shows the version, the credit and the money limit in force', () => {
    render(
      <UserSubscriptionPlanDetails
        locale="en"
        planOverview={{
          ...overview,
          terms: {
            priceVersion: 3,
            monthlyCreditMicroUsd: '2800000',
            monthlyCostLimitMicroUsd: null,
          },
        }}
        t={t}
      />,
    );

    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getByText('admin.userPlanTermsCredit')).toBeInTheDocument();
    expect(screen.getByText('adminPlans.form.shareNoLimit')).toBeInTheDocument();
  });
});
