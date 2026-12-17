import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { PlanDeepResearchFields } from '@/components/admin/plans/plan-deep-research-fields';
import { PLAN_FORM_DEFAULTS } from '@/constants/plan.constants';
import { createPlanSchema } from '@/lib/validation/plan.schema';
import type { PlanDeepResearchFieldsProps } from '@/types/plan.types';

function props(overrides: Partial<PlanDeepResearchFieldsProps> = {}): PlanDeepResearchFieldsProps {
  return {
    state: { ...PLAN_FORM_DEFAULTS, name: 'Free', slug: 'free' },
    fieldErrors: {},
    setField: vi.fn(),
    t: (key: string) => key,
    ...overrides,
  };
}

describe('PlanDeepResearchFields', () => {
  it('starts a new plan at 0 jobs, which keeps it off', () => {
    render(<PlanDeepResearchFields {...props()} />);

    expect(screen.getByLabelText('deepResearchPlan.admin.jobsPerMonth')).toHaveValue(0);
  });

  it('shows blank as no cap and reports typing', () => {
    const setField = vi.fn();
    render(
      <PlanDeepResearchFields
        {...props({
          setField,
          state: { ...PLAN_FORM_DEFAULTS, deepResearchJobsPerMonth: '' },
        })}
      />,
    );

    expect(screen.getByRole('checkbox', { name: 'featureAccess.admin.noCap' })).toBeChecked();
    fireEvent.change(screen.getByLabelText('deepResearchPlan.admin.jobsPerMonth'), {
      target: { value: '12' },
    });
    expect(setField).toHaveBeenCalledWith('deepResearchJobsPerMonth', '12');
  });

  it('shows the validation message of the field', () => {
    render(
      <PlanDeepResearchFields
        {...props({
          fieldErrors: { deepResearchJobsPerMonth: 'deepResearchPlan.admin.jobsInvalid' },
        })}
      />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('deepResearchPlan.admin.jobsInvalid');
  });
});

describe('the plan form schema for Deep research', () => {
  const jobs = createPlanSchema.shape.deepResearchJobsPerMonth;
  const size = createPlanSchema.shape.deepResearchJobSize;

  it.each([
    ['5', 5],
    ['0', 0],
    ['', null],
    ['100000', 100_000],
  ])('turns %j into %s', (typed, expected) => {
    const parsed = jobs.safeParse(typed);

    expect(parsed.success && parsed.data).toBe(expected);
  });

  it.each(['-1', '1.5', '100001', 'abc'])('refuses %j', (typed) => {
    expect(jobs.safeParse(typed).success).toBe(false);
  });

  it('takes the two sizes and refuses an unknown one', () => {
    expect(size.safeParse('STANDARD').success).toBe(true);
    expect(size.safeParse('LARGE').success).toBe(true);
    expect(size.safeParse('HUGE').success).toBe(false);
  });
});
