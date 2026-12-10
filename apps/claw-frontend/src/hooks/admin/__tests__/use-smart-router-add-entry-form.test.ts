import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { RouterConfigurationBillingModel, RouterProvider } from '@/enums/router-configuration.enum';
import { useSmartRouterAddEntryForm } from '@/hooks/admin/use-smart-router-add-entry-form';

// The catalog is a network query; this suite is about the form's own rules, so
// it is stubbed with a fixed two-provider catalog rather than wired to a
// QueryClient.
const CATALOG = [
  {
    id: 'dep-anthropic-1',
    provider: RouterProvider.ANTHROPIC,
    providerModelId: 'claude-sonnet-4-5',
    isValidated: true,
  },
  {
    id: 'dep-gemini-1',
    provider: RouterProvider.GEMINI,
    providerModelId: 'gemini-3.5-flash-lite',
    isValidated: false,
  },
];

vi.mock('@/hooks/admin/use-smart-router-selectable-deployments', () => ({
  useSmartRouterSelectableDeployments: () => ({
    deployments: CATALOG,
    isLoading: false,
    isError: false,
  }),
}));

const t = (key: string): string => key;
const render = () => renderHook(() => useSmartRouterAddEntryForm(t));

describe('useSmartRouterAddEntryForm', () => {
  it('starts with backend-matching defaults and no model', () => {
    const { result } = render();
    expect(result.current.billingModel).toBe(RouterConfigurationBillingModel.UNKNOWN);
    expect(result.current.attemptTimeoutMs).toBe(1600);
    expect(result.current.retries).toBe(0);
    expect(result.current.modelValue).toBeNull();
  });

  it('rejects a blank model alias', () => {
    const { result } = render();
    expect(result.current.buildInput()).toBeNull();
    expect(result.current.fieldErrors.modelAlias).toBeDefined();
  });

  it('offers every provider that has a deployment in one list', () => {
    const { result } = render();
    expect(result.current.modelGroups.map((group) => group.key)).toEqual([
      RouterProvider.ANTHROPIC,
      RouterProvider.GEMINI,
    ]);
  });

  // Picking a model sets its provider and pins the exact endpoint, so the pair
  // can never disagree and no name has to be matched again later.
  it('takes provider and deployment from the chosen model', () => {
    const { result } = render();

    act(() => result.current.selectModel('GEMINI::gemini-3.5-flash-lite'));

    expect(result.current.buildInput()).toMatchObject({
      provider: RouterProvider.GEMINI,
      modelAlias: 'gemini-3.5-flash-lite',
      deploymentId: 'dep-gemini-1',
    });
  });

  it('ignores a value the catalog does not have', () => {
    const { result } = render();

    act(() => result.current.selectModel('OPENAI::made-up'));

    expect(result.current.modelValue).toBeNull();
  });

  it('splits and trims triggers', () => {
    const { result } = render();
    act(() => {
      result.current.selectModel('ANTHROPIC::claude-sonnet-4-5');
      result.current.setTriggers('low_confidence, timeout ,  ');
    });
    expect(result.current.buildInput()?.triggers).toEqual(['low_confidence', 'timeout']);
  });

  it('reset returns every field to its default', () => {
    const { result } = render();
    act(() => {
      result.current.selectModel('ANTHROPIC::claude-sonnet-4-5');
      result.current.setRetries(5);
    });
    act(() => result.current.reset());
    expect(result.current.modelValue).toBeNull();
    expect(result.current.retries).toBe(0);
  });
});
