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

describe('PlanDeepResearchFields: price and size', () => {
  it('shows the plan price blank (the global price) and reports typing', () => {
    const setField = vi.fn();
    render(<PlanDeepResearchFields {...props({ setField })} />);

    const field = screen.getByLabelText('deepResearchPlan.admin.priceLabel');
    expect(field).toHaveValue('');
    expect(field).toHaveAttribute('placeholder', 'deepResearchPlan.admin.pricePlaceholder');
    fireEvent.change(field, { target: { value: '2.5' } });
    expect(setField).toHaveBeenCalledWith('deepResearchOveragePriceUsd', '2.5');
  });

  it('shows the price error under the field', () => {
    render(
      <PlanDeepResearchFields
        {...props({
          fieldErrors: { deepResearchOveragePriceMicroUsd: 'deepResearchPlan.admin.priceInvalid' },
        })}
      />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('deepResearchPlan.admin.priceInvalid');
    expect(screen.getByLabelText('deepResearchPlan.admin.priceLabel')).toHaveAttribute(
      'aria-invalid',
      'true',
    );
  });

  it('says what the chosen size means today from the live numbers', () => {
    const t = vi.fn((key: string) => key);
    render(
      <PlanDeepResearchFields
        {...props({
          t,
          sizeFacts: {
            STANDARD: { searches: 300, pages: 300, minutes: 60 },
            LARGE: { searches: 600, pages: 1000, minutes: 120 },
          },
        })}
      />,
    );

    expect(screen.getByTestId('plan-deep-research-size-means')).toHaveTextContent(
      'deepResearchPlan.admin.sizeMeans',
    );
    expect(t).toHaveBeenCalledWith('deepResearchPlan.admin.sizeMeans', {
      searches: 300,
      pages: 300,
      minutes: 60,
    });
  });

  it('follows the selected size: Large shows its own numbers', () => {
    const t = vi.fn((key: string) => key);
    render(
      <PlanDeepResearchFields
        {...props({
          t,
          state: { ...PLAN_FORM_DEFAULTS, deepResearchJobSize: 'LARGE' as never },
          sizeFacts: {
            STANDARD: { searches: 300, pages: 300, minutes: 60 },
            LARGE: { searches: 600, pages: 1000, minutes: 120 },
          },
        })}
      />,
    );

    expect(t).toHaveBeenCalledWith('deepResearchPlan.admin.sizeMeans', {
      searches: 600,
      pages: 1000,
      minutes: 120,
    });
  });

  it('shows plain help text when the live numbers cannot be read', () => {
    render(<PlanDeepResearchFields {...props()} />);

    expect(screen.getByTestId('plan-deep-research-size-means')).toHaveTextContent(
      'deepResearchPlan.admin.sizeMeansUnknown',
    );
  });
});

describe('the plan form schema for Deep research', () => {
  const price = createPlanSchema.shape.deepResearchOveragePriceMicroUsd;

  it.each([
    ['', null],
    ['  ', null],
    ['1', 1_000_000],
    ['2.5', 2_500_000],
    ['0.10', 100_000],
    ['50', 50_000_000],
  ])('turns the price %j into %s micro-USD (blank = the global price)', (typed, expected) => {
    const parsed = price.safeParse(typed);

    expect(parsed.success && parsed.data).toBe(expected);
  });

  it.each(['0', '0.09', '50.01', '-1', 'abc', '1.2345678', '1,5'])(
    'refuses the price %j',
    (typed) => {
      const parsed = price.safeParse(typed);

      expect(parsed.success).toBe(false);
      expect(parsed.error?.issues[0]?.message).toBe('deepResearchPlan.admin.priceInvalid');
    },
  );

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

describe('the money cap per job', () => {
  const cost = createPlanSchema.shape.deepResearchMaxCostMicroUsdPerJob;

  it('shows the field next to the job count and reports typing', () => {
    const setField = vi.fn();
    render(
      <PlanDeepResearchFields
        {...props({
          setField,
          state: { ...PLAN_FORM_DEFAULTS, deepResearchMaxCostPerJob: '1.5' },
        })}
      />,
    );

    const field = screen.getByLabelText('deepResearchPlan.admin.maxCostPerJob');
    expect(field).toHaveValue(1.5);
    fireEvent.change(field, { target: { value: '2' } });
    expect(setField).toHaveBeenCalledWith('deepResearchMaxCostPerJob', '2');
  });

  it('shows the validation message of the field', () => {
    render(
      <PlanDeepResearchFields
        {...props({
          fieldErrors: {
            deepResearchMaxCostMicroUsdPerJob: 'deepResearchPlan.admin.maxCostInvalid',
          },
        })}
      />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('deepResearchPlan.admin.maxCostInvalid');
  });

  it.each([
    ['1', 1_000_000],
    ['0.10', 100_000],
    ['50', 50_000_000],
    ['', null],
  ])('turns %j dollars into %s micro-USD', (typed, expected) => {
    const parsed = cost.safeParse(typed);

    expect(parsed.success && parsed.data).toBe(expected);
  });

  it.each(['0', '0.09', '50.01', '-1', 'abc', '1.1234567'])('refuses %j', (typed) => {
    expect(cost.safeParse(typed).success).toBe(false);
  });
});
