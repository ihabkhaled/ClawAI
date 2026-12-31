import { useMemo } from 'react';

import { useAvailableConnectorModels } from '@/hooks/chat/use-available-connector-models';
import { useModelPlanAccess } from '@/hooks/chat/use-model-plan-access';
import { useModelSizes } from '@/hooks/chat/use-model-sizes';
import { useLocalModels } from '@/hooks/ollama/use-local-models';
import { useTranslation } from '@/lib/i18n';
import type { JudgeModelOption } from '@/types';
import { compareModelsByRecency } from '@/utilities/model-recency.utility';
import { buildModelScaleText, resolveModelScale } from '@/utilities/model-scale.utility';

// A judge is a role any text model can perform. Local Ollama models keep their
// plain name as the value (backend resolves them as local). Cloud connector
// models are encoded as `PROVIDER:model` so the backend judge path can route
// them through the normal token-accounted execution (the provider prefix is a
// ConnectorProvider enum value, which disambiguates it from a local `name:tag`).
export function useJudgeModelOptions(): {
  options: JudgeModelOption[];
  isLoading: boolean;
} {
  const { t, locale } = useTranslation();
  const { lookup: lookupSize } = useModelSizes();
  const { models: localModels, isLoading: isLoadingLocal } = useLocalModels();
  // Use the USER-facing connector catalog endpoint (MODEL_USE_ALLOWED), NOT
  // the admin connectors list — otherwise normal users get only local models
  // in the judge picker even though the backend now accepts any cloud judge.
  const { models: cloudModels, isLoading: isLoadingCloud } = useAvailableConnectorModels();
  const { isLocked, isHidden } = useModelPlanAccess(cloudModels);

  const options = useMemo((): JudgeModelOption[] => {
    const local = localModels
      .filter((m) => m.isInstalled && !m.roles.some((r) => r.role === 'ROUTER' && r.isActive))
      .map((m) => {
        const fullName = m.tag && m.tag !== 'latest' ? `${m.name}:${m.tag}` : m.name;
        return {
          option: {
            value: fullName,
            label: fullName,
            scale: buildModelScaleText(
              resolveModelScale({
                runtimeParameterText: m.parameters,
                entry: lookupSize('local-ollama', fullName, `${m.name}:${m.tag}`),
              }),
              t,
              locale,
            ),
          },
          sortable: { provider: 'local-ollama', model: fullName, displayName: fullName },
        };
      });

    const shown = cloudModels.filter((m) => !isHidden(m.provider, m.modelKey));
    const cloud = shown.map((m) => ({
      option: {
        value: `${m.provider}:${m.modelKey}`,
        label: `${m.provider} · ${m.displayName || m.modelKey}`,
        scale: buildModelScaleText(
          resolveModelScale({
            contextTokens: m.maxContextTokens,
            entry: lookupSize(m.provider, m.modelKey),
          }),
          t,
          locale,
        ),
        // Only a locked model carries the flag; an allowed one keeps its plain shape.
        ...(isLocked(m.provider, m.modelKey) ? { isLocked: true } : {}),
      },
      sortable: {
        provider: m.provider,
        model: m.modelKey,
        displayName: m.displayName || m.modelKey,
      },
    }));

    // Newest first, via the SAME comparator the model picker and the public
    // pages use. This list was still on localeCompare after the others moved,
    // so the judge dropdown offered GPT 3.5 Turbo at the top while every other
    // model list in the product led with GPT 5.6.
    return [...local, ...cloud]
      .sort((a, b) => compareModelsByRecency(a.sortable, b.sortable))
      .map((entry) => entry.option);
  }, [localModels, cloudModels, isLocked, isHidden, lookupSize, t, locale]);

  return { options, isLoading: isLoadingLocal || isLoadingCloud };
}
