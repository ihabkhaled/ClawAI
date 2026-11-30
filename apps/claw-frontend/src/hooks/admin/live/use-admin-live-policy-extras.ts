import { useCallback, type Dispatch, type SetStateAction } from 'react';

import { LiveVisionBilling } from '@/enums/live.enum';
import type { LivePolicyExtraActions, LivePolicyFormValues } from '@/types/live-admin.types';

/** The policy editor's fields added with ADR-242: plan rows, platforms, vision, context card. */
export function useAdminLivePolicyExtras(
  setValues: Dispatch<SetStateAction<LivePolicyFormValues | null>>,
  onChange: () => void,
): LivePolicyExtraActions {
  const apply = useCallback(
    (change: (values: LivePolicyFormValues) => LivePolicyFormValues): void => {
      setValues((current) => (current === null ? current : change(current)));
      onChange();
    },
    [setValues, onChange],
  );

  return {
    addPlan: (slug) =>
      apply((values) =>
        values.plans.some((row) => row.plan === slug)
          ? values
          : { ...values, plans: [...values.plans, { ...values.defaultPlan, plan: slug }] },
      ),
    toggleServerPullPlatform: (platform, isOn) =>
      apply((values) => ({
        ...values,
        serverPullPlatforms: isOn
          ? [...new Set([...values.serverPullPlatforms, platform])]
          : values.serverPullPlatforms.filter((item) => item !== platform),
      })),
    setVisionBilling: (value) =>
      apply((values) => ({
        ...values,
        visionBilling:
          Object.values(LiveVisionBilling).find((item) => item === value) ?? values.visionBilling,
      })),
    setTwitchClientId: (twitchClientId) => apply((values) => ({ ...values, twitchClientId })),
    setContextBrief: (field, value) =>
      apply((values) => ({
        ...values,
        contextBrief: { ...values.contextBrief, [field]: value },
      })),
  };
}
