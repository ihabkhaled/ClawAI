import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { PlanAffordabilityCard } from '@/components/admin/plans/plan-affordability-card';

const t = (key: string, values?: Record<string, string | number>): string =>
  values === undefined ? key : `${key} ${Object.values(values).join(' ')}`;

const plan = {
  planId: 'p1',
  name: 'Starter',
  slug: 'starter',
  monthlyBudgetMicroUsd: 2_000_000,
  isTopPlan: false,
  show: [],
  hide: [],
  hidden: [{ provider: 'OPENAI', model: 'dear', costClass: 'ULTRA', affordableTokens: 70_000 }],
};

describe('PlanAffordabilityCard', () => {
  it('says why a model is hidden and forces it back with one click', () => {
    const onSave = vi.fn();
    render(
      <PlanAffordabilityCard
        plan={plan}
        neededTokens={1_000_000}
        groups={[]}
        isLoadingModels={false}
        isSaving={false}
        onSave={onSave}
        locale="en"
        t={t}
      />,
    );

    expect(screen.getByText('planAffordability.buys 70,000 1,000,000')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'planAffordability.alwaysShow' }));
    expect(onSave).toHaveBeenCalledWith('p1', { show: ['OPENAI/dear'], hide: [] });
  });
});
