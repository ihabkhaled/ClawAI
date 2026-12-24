import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { PlanFileAllowanceFields } from '@/components/admin/plans/plan-file-allowance-fields';
import { PLAN_FILE_CAP_UNLIMITED, PLAN_FORM_DEFAULTS } from '@/constants/plan.constants';

const t = (key: string): string => key;

describe('PlanFileAllowanceFields', () => {
  it('shows a blank field as the platform default, not as unlimited', () => {
    render(
      <PlanFileAllowanceFields
        state={PLAN_FORM_DEFAULTS}
        fieldErrors={{}}
        setField={vi.fn()}
        t={t}
      />,
    );
    expect(screen.getByLabelText('adminPlans.form.maxFileTransformsPerDay')).toHaveValue(null);
    for (const box of screen.getAllByRole('checkbox')) {
      expect(box).not.toBeChecked();
    }
  });

  it('switches between unlimited and a number, and shows an error', () => {
    const setField = vi.fn();
    render(
      <PlanFileAllowanceFields
        state={{ ...PLAN_FORM_DEFAULTS, maxFileGenerationsPerDay: PLAN_FILE_CAP_UNLIMITED }}
        fieldErrors={{ maxFileTransformsPerDay: 'adminPlans.form.filesPerDayInvalid' }}
        setField={setField}
        t={t}
      />,
    );
    const [generations, transforms] = screen.getAllByRole('checkbox');
    expect(generations).toBeChecked();
    fireEvent.click(generations as HTMLElement);
    expect(setField).toHaveBeenLastCalledWith('maxFileGenerationsPerDay', '0');
    fireEvent.click(transforms as HTMLElement);
    expect(setField).toHaveBeenLastCalledWith('maxFileTransformsPerDay', PLAN_FILE_CAP_UNLIMITED);
    fireEvent.change(screen.getByLabelText('adminPlans.form.maxFileTransformsPerDay'), {
      target: { value: '15' },
    });
    expect(setField).toHaveBeenLastCalledWith('maxFileTransformsPerDay', '15');
    expect(screen.getByRole('alert').textContent).toBe('adminPlans.form.filesPerDayInvalid');
  });
});
