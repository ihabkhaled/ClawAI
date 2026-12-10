import { PLATFORM_MODEL_NON_TEXT_BADGES } from '@/constants/platform-model.constants';
import {
  CATALOG_PROVIDER_TO_ROUTER_PROVIDER,
  NON_ROUTING_MODEL_ID_PATTERN,
  SPEECH_MODEL_ID_PATTERN,
} from '@/constants/smart-router-admin.constants';
import { AssistantModelNeed } from '@/enums/assistant-model-need.enum';
import { ModelCapabilityBadge } from '@/enums/model-capability-badge.enum';
import { RouterProvider } from '@/enums/router-configuration.enum';
import type { ModelSelection } from '@/types';
import type { GroupedModels, ModelPickerGroup } from '@/types/component.types';
import type { TranslateFunction } from '@/types/i18n.types';
import type {
  AssistantRolePickerRule,
  SelectableDeployment,
} from '@/types/smart-router-admin.types';

import {
  decodeModelValue,
  encodeModelValue,
  groupedModelsToPickerGroups,
} from './model-selector.utility';
import { routerProviderLabel } from './route-label.utility';

/** The router's name for a chat catalogue provider; null when the router cannot name it. */
export function routerProviderForCatalog(catalogProvider: string): RouterProvider | null {
  return (
    CATALOG_PROVIDER_TO_ROUTER_PROVIDER[catalogProvider] ??
    Object.values(RouterProvider).find((provider) => provider === catalogProvider) ??
    null
  );
}

function canDo(model: ModelSelection, need: AssistantModelNeed): boolean {
  if (need === AssistantModelNeed.Speech) {
    return SPEECH_MODEL_ID_PATTERN.test(model.model);
  }
  if (PLATFORM_MODEL_NON_TEXT_BADGES.some((badge) => model.capabilities?.includes(badge))) {
    return false;
  }
  return (
    need !== AssistantModelNeed.Vision ||
    model.capabilities?.includes(ModelCapabilityBadge.Vision) === true
  );
}

/**
 * The chat picker's list, kept to what one assistant role can run. These calls are paid by the
 * platform, so the admin's own plan never locks or dims a model.
 */
export function assistantModelPickerGroups(
  groupedModels: GroupedModels[],
  rule: AssistantRolePickerRule,
): ModelPickerGroup[] {
  const capable = groupedModels
    .filter((group) => {
      const provider = routerProviderForCatalog(group.provider);
      return provider !== null && (rule.providers?.includes(provider) ?? true);
    })
    .map((group) => ({
      ...group,
      models: group.models
        .filter((model) => canDo(model, rule.need))
        .map((model) => ({ ...model, isLocked: false, outsideAllowance: false })),
    }))
    .filter((group) => group.models.length > 0);
  return groupedModelsToPickerGroups(capable);
}

/** A picked catalogue value as the router stores it. */
export function assistantModelFromPickerValue(
  value: string,
): { provider: RouterProvider; modelAlias: string } | null {
  const decoded = decodeModelValue(value);
  const provider = decoded === null ? null : routerProviderForCatalog(decoded.provider);
  return decoded === null || provider === null ? null : { provider, modelAlias: decoded.model };
}

/**
 * The deployments a chain entry may name: text models only, one per provider and model id (the
 * registry holds several; a validated one wins).
 */
export function routingDeployments(
  deployments: readonly SelectableDeployment[],
): SelectableDeployment[] {
  const byModel = new Map<string, SelectableDeployment>();
  for (const deployment of deployments) {
    if (NON_ROUTING_MODEL_ID_PATTERN.test(deployment.providerModelId)) {
      continue;
    }
    const key = encodeModelValue(deployment.provider, deployment.providerModelId);
    if (byModel.get(key)?.isValidated !== true) {
      byModel.set(key, deployment);
    }
  }
  return [...byModel.values()];
}

/** The router chain's choices: one group per provider that has a registry deployment. */
export function deploymentPickerGroups(
  deployments: readonly SelectableDeployment[],
  t: TranslateFunction,
): ModelPickerGroup[] {
  const providers = [...new Set(deployments.map((deployment) => deployment.provider))];
  return providers.map((provider) => ({
    key: provider,
    label: routerProviderLabel(provider, t),
    options: deployments
      .filter((deployment) => deployment.provider === provider)
      .map((deployment) => ({
        value: encodeModelValue(provider, deployment.providerModelId),
        label: deployment.providerModelId,
        scale: deployment.scale,
        specifications: deployment.isValidated
          ? undefined
          : [t('smartRouterAdmin.entryForm.modelUnvalidatedSuffix')],
      })),
  }));
}
