import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { PLAN_CLEARABLE_FIELDS } from '@/constants/plan.constants';
import { usePlanForm } from '@/hooks/plans/use-plan-form';
import type { PlanView } from '@/types';

const seed = {
  id: 'p1',
  name: 'Pro',
  slug: 'pro',
  description: 'qa plan',
  displayOrder: 1,
  isPublic: true,
  isTrial: false,
  trialDurationDays: null,
  isActive: true,
  dailyTokenQuota: 1000,
  weeklyTokenQuota: 3000,
  monthlyTokenQuota: 5000,
  monthlyProviderCostCeilingMicroUsd: null,
  paygCreditPercentBps: 0,
  maxChatsPerDay: 1,
  maxMessagesPerDay: 2,
  maxWorkspaceConnections: 3,
  maxContextPacks: 4,
  maxMemoryItems: 5,
  maxVideoSeconds: null,
  maxInstalledPlugins: null,
  maxUserMcpServers: null,
} as unknown as PlanView;

describe('clearing a plan limit', () => {
  it('sends null for every limit and the description an admin emptied', () => {
    const { result } = renderHook(() => usePlanForm(seed));
    act(() => {
      for (const field of PLAN_CLEARABLE_FIELDS) {
        result.current.setField(field, '');
      }
    });
    const request = result.current.buildUpdateRequest();
    for (const field of PLAN_CLEARABLE_FIELDS) {
      expect(request).toHaveProperty(field, null);
    }
  });

  it('leaves untouched limits as they are', () => {
    const { result } = renderHook(() => usePlanForm(seed));
    expect(result.current.buildUpdateRequest()).toMatchObject({
      description: 'qa plan',
      monthlyTokenQuota: 5000,
    });
  });
});
