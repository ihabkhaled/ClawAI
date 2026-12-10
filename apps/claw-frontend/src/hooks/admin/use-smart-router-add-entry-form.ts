import { useCallback, useMemo, useState } from 'react';

import { SMART_ROUTER_ENTRY_FORM_DEFAULTS } from '@/constants/smart-router-admin.constants';
import type {
  RouterChainEntryRole,
  RouterProvider,
  RouterConfigurationBillingModel,
} from '@/enums/router-configuration.enum';
import type { TranslateFunction } from '@/types/i18n.types';
import type {
  ChainEntryInput,
  UseSmartRouterAddEntryFormResult,
} from '@/types/smart-router-admin.types';
import {
  deploymentPickerGroups,
  routingDeployments,
} from '@/utilities/assistant-model-picker.utility';
import { decodeModelValue, encodeModelValue } from '@/utilities/model-selector.utility';

import { useSmartRouterSelectableDeployments } from './use-smart-router-selectable-deployments';

/** Local form state for the "add chain entry" form. Covers the fields an
 * operator needs day to day (provider, model, role, billing model,
 * timeout, retries, triggers); the deployment id is bound by the model choice,
 * never typed (rules/71). `enabled` and
 * `skipWhenProviderCircuitOpen` default to the backend's own Zod defaults
 * and `minConfidence` / `maxCostMicroUsd` are left unset — advanced per-entry
 * tuning is available by editing the entry after it lands, not in this
 * quick-add form. */
export function useSmartRouterAddEntryForm(t: TranslateFunction): UseSmartRouterAddEntryFormResult {
  const [provider, setProvider] = useState<RouterProvider>(
    SMART_ROUTER_ENTRY_FORM_DEFAULTS.provider,
  );
  const [modelAlias, setModelAlias] = useState('');
  const [role, setRole] = useState<RouterChainEntryRole>(SMART_ROUTER_ENTRY_FORM_DEFAULTS.role);
  const [billingModel, setBillingModel] = useState<RouterConfigurationBillingModel>(
    SMART_ROUTER_ENTRY_FORM_DEFAULTS.billingModel,
  );
  const [deploymentId, setDeploymentId] = useState('');
  const { deployments: registry, isLoading: isLoadingModels } =
    useSmartRouterSelectableDeployments();
  const deployments = useMemo(() => routingDeployments(registry), [registry]);
  const modelGroups = useMemo(() => deploymentPickerGroups(deployments, t), [deployments, t]);
  const [attemptTimeoutMs, setAttemptTimeoutMs] = useState<number>(
    SMART_ROUTER_ENTRY_FORM_DEFAULTS.attemptTimeoutMs,
  );
  const [retries, setRetries] = useState<number>(SMART_ROUTER_ENTRY_FORM_DEFAULTS.retries);
  const [triggers, setTriggers] = useState('');

  /** Choosing a model also sets its provider and binds its deployment, so the entry is pinned to
   * the exact endpoint the admin picked instead of being matched by name later. */
  const selectModel = useCallback(
    (value: string | null): void => {
      const picked = value === null ? null : decodeModelValue(value);
      const match = deployments.find(
        (deployment) =>
          deployment.provider === picked?.provider && deployment.providerModelId === picked.model,
      );
      if (match === undefined) {
        return;
      }
      setProvider(match.provider);
      setModelAlias(match.providerModelId);
      setDeploymentId(match.id);
    },
    [deployments],
  );

  const fieldErrors = useMemo(
    () => (modelAlias.trim().length === 0 ? { modelAlias: ['required'] } : {}),
    [modelAlias],
  );

  const buildInput = useCallback((): ChainEntryInput | null => {
    const trimmedAlias = modelAlias.trim();
    if (trimmedAlias.length === 0) {
      return null;
    }
    return {
      role,
      provider,
      modelAlias: trimmedAlias,
      deploymentId: deploymentId.trim().length > 0 ? deploymentId.trim() : undefined,
      enabled: SMART_ROUTER_ENTRY_FORM_DEFAULTS.enabled,
      attemptTimeoutMs,
      retries,
      triggers: triggers
        .split(',')
        .map((trigger) => trigger.trim())
        .filter((trigger) => trigger.length > 0),
      skipWhenProviderCircuitOpen: SMART_ROUTER_ENTRY_FORM_DEFAULTS.skipWhenProviderCircuitOpen,
      billingModel,
    };
  }, [attemptTimeoutMs, billingModel, deploymentId, modelAlias, provider, retries, role, triggers]);

  const reset = useCallback((): void => {
    setProvider(SMART_ROUTER_ENTRY_FORM_DEFAULTS.provider);
    setModelAlias('');
    setRole(SMART_ROUTER_ENTRY_FORM_DEFAULTS.role);
    setBillingModel(SMART_ROUTER_ENTRY_FORM_DEFAULTS.billingModel);
    setDeploymentId('');
    setAttemptTimeoutMs(SMART_ROUTER_ENTRY_FORM_DEFAULTS.attemptTimeoutMs);
    setRetries(SMART_ROUTER_ENTRY_FORM_DEFAULTS.retries);
    setTriggers('');
  }, []);

  return {
    modelGroups,
    modelValue: modelAlias.length === 0 ? null : encodeModelValue(provider, modelAlias),
    selectModel,
    isLoadingModels,
    role,
    setRole,
    billingModel,
    setBillingModel,
    deploymentId,
    attemptTimeoutMs,
    setAttemptTimeoutMs,
    retries,
    setRetries,
    triggers,
    setTriggers,
    fieldErrors,
    buildInput,
    reset,
  };
}
