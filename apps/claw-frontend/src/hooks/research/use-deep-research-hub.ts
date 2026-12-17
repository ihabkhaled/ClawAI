import {
  DEEP_RESEARCH_MODEL_ROLES,
  DEEP_RESEARCH_PRICE_SETTING_KEY,
  DEEP_RESEARCH_REGISTRY_SCOPES,
} from '@/constants/deep-research-hub.constants';
import { useAssistantModels } from '@/hooks/admin/use-assistant-models';
import { useRegistrySettings } from '@/hooks/admin/use-registry-settings';
import { useResearchProviderAdminList } from '@/hooks/research/use-research-providers';
import type { UseDeepResearchHubReturn } from '@/types/deep-research-hub.types';
import type { DeepResearchAdminView } from '@/types/deep-research.types';

/**
 * What the hub reads from other places to say how ready Deep research is: the stored vendor keys, the three model
 * roles, the price and the research registry. Each fact is null while it loads or cannot be read, so the list
 * says "checking" and never a wrong number.
 */
export function useDeepResearchHub(view: DeepResearchAdminView | null): UseDeepResearchHubReturn {
  const providers = useResearchProviderAdminList();
  const planner = useAssistantModels(DEEP_RESEARCH_MODEL_ROLES[0] ?? '');
  const notes = useAssistantModels(DEEP_RESEARCH_MODEL_ROLES[1] ?? '');
  const writer = useAssistantModels(DEEP_RESEARCH_MODEL_ROLES[2] ?? '');
  const auth = useRegistrySettings(DEEP_RESEARCH_REGISTRY_SCOPES.price, true);
  const research = useRegistrySettings(DEEP_RESEARCH_REGISTRY_SCOPES.research, true);

  const roles = [planner, notes, writer];
  const modelsKnown = roles.every((role) => !role.isLoading && !role.isError);
  const price = auth.items.find((item) => item.key === DEEP_RESEARCH_PRICE_SETTING_KEY)?.value;
  const priceNumber = typeof price === 'string' || typeof price === 'number' ? Number(price) : NaN;

  return {
    facts: {
      availability: view?.availability ?? null,
      worker: view?.worker ?? null,
      keys:
        providers.isLoading || providers.isError
          ? null
          : {
              stored: providers.providers.filter((provider) => provider.hasSecret).length,
              total: providers.providers.length,
            },
      models: modelsKnown
        ? {
            set: roles.filter((role) => role.entries.some((entry) => entry.enabled)).length,
            total: roles.length,
          }
        : null,
    },
    priceMicroUsd: Number.isFinite(priceNumber) ? priceNumber : null,
    researchSettings:
      research.isLoading || research.isError
        ? null
        : {
            count: research.items.length,
            changed: research.items.filter((item) => !item.isDefault).length,
          },
  };
}
