import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { PLAN_FILE_CAP_UNLIMITED } from '@/constants/plan.constants';
import { usePlanForm } from '@/hooks/plans/use-plan-form';
import type { PlanView } from '@/types';

const plan = (caps: Partial<PlanView>): PlanView =>
  ({
    id: 'p1',
    name: 'Pro',
    slug: 'pro',
    description: null,
    displayOrder: 1,
    isPublic: true,
    isTrial: false,
    trialDurationDays: null,
    isActive: true,
    dailyTokenQuota: 1000,
    weeklyTokenQuota: null,
    monthlyTokenQuota: null,
    monthlyProviderCostCeilingMicroUsd: null,
    paygCreditPercentBps: 0,
    maxChatsPerDay: null,
    maxMessagesPerDay: null,
    maxWorkspaceConnections: null,
    maxContextPacks: null,
    maxMemoryItems: null,
    maxVideoSeconds: null,
    maxInstalledPlugins: null,
    maxUserMcpServers: null,
    ...caps,
  }) as PlanView;

const INVALID = 'adminPlans.form.filesPerDayInvalid';

describe('files per day on a plan', () => {
  it('leaves an absent cap out of the request, so the platform default stays', () => {
    // Regression guard: sending null here would silently give the plan unlimited files.
    const seed = plan({});
    const { result } = renderHook(() => usePlanForm(seed));
    expect(result.current.state.maxFileTransformsPerDay).toBe('');
    const request = result.current.buildUpdateRequest();
    expect(request).not.toBeNull();
    expect(request?.maxFileGenerationsPerDay).toBeUndefined();
    expect(request?.maxFileTransformsPerDay).toBeUndefined();
  });

  it('keeps "no cap", 0 and a number apart', () => {
    const seed = plan({ maxFileGenerationsPerDay: null, maxFileTransformsPerDay: 0 });
    const { result } = renderHook(() => usePlanForm(seed));
    expect(result.current.state.maxFileGenerationsPerDay).toBe(PLAN_FILE_CAP_UNLIMITED);
    expect(result.current.state.maxFileTransformsPerDay).toBe('0');
    expect(result.current.buildUpdateRequest()).toMatchObject({
      maxFileGenerationsPerDay: null,
      maxFileTransformsPerDay: 0,
    });
    act(() => result.current.setField('maxFileTransformsPerDay', '40'));
    expect(result.current.buildUpdateRequest()).toMatchObject({ maxFileTransformsPerDay: 40 });
  });

  it('asks for the platform default when a cap that is set is emptied', () => {
    // Regression guard: leaving the field out would keep the old number while the form showed none.
    const seed = plan({ maxFileGenerationsPerDay: 10, maxFileTransformsPerDay: null });
    const { result } = renderHook(() => usePlanForm(seed));
    act(() => result.current.setField('maxFileGenerationsPerDay', ' '));
    expect(result.current.buildUpdateRequest()).toMatchObject({
      maxFileGenerationsPerDay: 'DEFAULT',
      maxFileTransformsPerDay: null,
    });
    act(() => result.current.setField('maxFileTransformsPerDay', ''));
    expect(result.current.buildUpdateRequest()).toMatchObject({
      maxFileGenerationsPerDay: 'DEFAULT',
      maxFileTransformsPerDay: 'DEFAULT',
    });
  });

  it('never sends the word on create, where an omitted cap already means the default', () => {
    const { result } = renderHook(() => usePlanForm(null));
    act(() => {
      result.current.setField('name', 'Custom');
      result.current.setField('slug', 'custom');
    });
    const request = result.current.buildCreateRequest();
    expect(request).not.toBeNull();
    expect(request?.maxFileTransformsPerDay).toBeUndefined();
  });

  it.each(['-1', '1.5', '100001', 'abc'])('refuses %s with a translated error', (value) => {
    const { result } = renderHook(() => usePlanForm(null));
    act(() => {
      result.current.setField('name', 'Custom');
      result.current.setField('slug', 'custom');
      result.current.setField('maxFileGenerationsPerDay', value);
    });
    act(() => {
      expect(result.current.buildCreateRequest()).toBeNull();
    });
    expect(result.current.fieldErrors.maxFileGenerationsPerDay).toBe(INVALID);
  });
});
