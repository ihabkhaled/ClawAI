import { useMemo } from 'react';

import { IMAGE_CAPABILITIES } from '@/constants/image.constants';
import { FrontierDownloadStatus } from '@/enums/local-frontier.enum';
import { ModelCapabilityBadge } from '@/enums/model-capability-badge.enum';
import { useAvailableConnectorModels } from '@/hooks/chat/use-available-connector-models';
import { useLocalModelAvailability } from '@/hooks/chat/use-local-model-availability';
import { useModelPlanAccess } from '@/hooks/chat/use-model-plan-access';
import { useModelSizes } from '@/hooks/chat/use-model-sizes';
import { useFrontierCatalog } from '@/hooks/local-frontier/use-frontier-catalog';
import { useLocalModels } from '@/hooks/ollama/use-local-models';
import { useTranslation } from '@/lib/i18n';
import type { GroupedModels, ModelSelection } from '@/types';
import type { UseAvailableModelsOptions } from '@/types/model-access.types';
import { compareModelsByRecency, getLocalModelSpecificationLabels } from '@/utilities';
import { localOnlyModelGroups } from '@/utilities/local-model-scope.utility';
import { getConnectorModelCapabilityBadges } from '@/utilities/media-capabilities.utility';
import { typeModelsByMediaKind } from '@/utilities/model-picker-media-kind.utility';
import { withoutHiddenModels } from '@/utilities/model-plan-access.utility';
import { planAccessPairs } from '@/utilities/model-plan-pairs.utility';
import { buildModelScaleText, resolveModelScale } from '@/utilities/model-scale.utility';

const PROVIDER_LABELS: Record<string, string> = {
  'local-ollama': 'Ollama (Local)',
  'local-llamacpp': 'llama.cpp Frontier (Local)',
  OLLAMA: 'Ollama (Connector)',
  OPENAI: 'OpenAI',
  ANTHROPIC: 'Anthropic',
  GEMINI: 'Google Gemini',
  DEEPSEEK: 'DeepSeek',
  AWS_BEDROCK: 'AWS Bedrock',
  LLAMACPP: 'llama.cpp (Connector)',
  IMAGE_OPENAI: 'OpenAI (Image)',
  IMAGE_GEMINI: 'Gemini (Image)',
  IMAGE_LOCAL: 'Local (Image)',
};

export function useAvailableModels(options?: UseAvailableModelsOptions): {
  groupedModels: GroupedModels[];
  isLoading: boolean;
} {
  const localOnly = options?.localOnly === true;
  const { t, locale } = useTranslation();
  const { lookup: lookupSize } = useModelSizes();
  const { models, isLoading: isLoadingCloud } = useAvailableConnectorModels();
  const { models: localModels, isLoading: isLoadingLocal } = useLocalModels();
  const frontierQuery = useFrontierCatalog({ limit: 100 });
  const frontierEntries = useMemo(() => frontierQuery.data?.data ?? [], [frontierQuery.data?.data]);
  const local = useLocalModelAvailability(localOnly);
  // The plan applies to local picks as well, so they are asked about with the connector models.
  const accessPairs = useMemo(
    () => planAccessPairs(models, localModels, frontierEntries, local.availability),
    [models, localModels, frontierEntries, local.availability],
  );
  const { isLocked, isHidden, getCostInfo } = useModelPlanAccess(accessPairs);

  const groupedModels = useMemo((): GroupedModels[] => {
    const groups = new Map<string, ModelSelection[]>();
    const localModelNames = new Set<string>();

    // Add local Frontier (llama.cpp) models that are downloaded locally.
    for (const entry of frontierEntries) {
      if (entry.downloadStatus !== FrontierDownloadStatus.READY) {
        continue;
      }
      const provider = 'local-llamacpp';
      const fullModelName = `${entry.name}:${entry.tag}`;
      const existing = groups.get(provider) ?? [];
      existing.push({
        provider,
        model: fullModelName,
        isLocked: isLocked(provider, fullModelName),
        displayName: `${entry.displayName} (${entry.parameterCount})`,
        // The catalog's own numbers: a file on this machine, so its size is known exactly.
        scale: buildModelScaleText(
          resolveModelScale({
            contextTokens: entry.contextLength,
            parameterBillions: entry.totalParamsB,
            activeParameterBillions:
              entry.activeParamsB < entry.totalParamsB ? entry.activeParamsB : null,
          }),
          t,
          locale,
        ),
      });
      groups.set(provider, existing);
    }

    // Add local Ollama models first.
    for (const model of localModels) {
      if (!model.isInstalled) {
        continue;
      }
      const provider = 'local-ollama';
      const existing = groups.get(provider) ?? [];
      const fullModelName =
        model.tag && model.tag !== 'latest' ? `${model.name}:${model.tag}` : model.name;
      existing.push({
        provider,
        model: fullModelName,
        isLocked: isLocked(provider, fullModelName),
        displayName: `${fullModelName} (${model.family ?? 'local'})`,
        specifications: getLocalModelSpecificationLabels(model, t),
        // Ollama reports the size of the installed file; the registry fills the window.
        scale: buildModelScaleText(
          resolveModelScale({
            runtimeParameterText: model.parameters,
            entry: lookupSize(provider, fullModelName, `${model.name}:${model.tag}`),
          }),
          t,
          locale,
        ),
      });
      localModelNames.add(fullModelName);
      localModelNames.add(`${model.name}:${model.tag}`);
      localModelNames.add(model.name);
      groups.set(provider, existing);
    }

    // Add connector models while keeping local downloaded Ollama entries in the local section only.
    for (const model of models) {
      if (model.provider === 'OLLAMA' && localModelNames.has(model.modelKey)) {
        continue;
      }
      const provider = model.provider;
      const existing = groups.get(provider) ?? [];
      const cost = getCostInfo(provider, model.modelKey);
      existing.push({
        provider,
        model: model.modelKey,
        displayName: model.displayName || model.modelKey,
        // This row's own flags — never the provider's. See ModelCapabilityBadge.
        capabilities: getConnectorModelCapabilityBadges(model),
        // Not on the user's plan: the pickers dim it and refuse the click. The send is still gated server-side.
        isLocked: isLocked(provider, model.modelKey),
        // A hint only: the pickers mark the band and dim a model credit would pay for, never block it.
        costClass: cost.costClass,
        outsideAllowance: cost.coveredByAllowance === false ? true : undefined,
        // The connector's own window, else the registry's; the parameter count only the registry has.
        scale: buildModelScaleText(
          resolveModelScale({
            contextTokens: model.maxContextTokens,
            entry: lookupSize(provider, model.modelKey),
          }),
          t,
          locale,
        ),
      });
      groups.set(provider, existing);
    }

    const result: GroupedModels[] = [];
    for (const [provider, providerModels] of groups) {
      result.push({
        provider,
        label: PROVIDER_LABELS[provider] ?? provider,
        // Newest first, not alphabetical. Model names sort close to
        // REVERSE-chronologically, so `localeCompare` reliably put the oldest
        // thing a provider still serves at the top: "Chatgpt Image Latest" and
        // "GPT 3.5 Turbo" above "GPT 5.4", in a list ~180 long.
        models: typeModelsByMediaKind(providerModels.toSorted(compareModelsByRecency), t),
      });
    }

    // Image generation is offered only where it can actually run.
    //
    // These three used to be pushed unconditionally, so the composer advertised
    // "Gemini (Image)" and "GPT Image 1" on an install with no Google or OpenAI
    // connector, and "SDXL Turbo (Local)" with no local image runtime deployed
    // — the local-ai compose profile is opt-in. Picking any of them produced a
    // 403, which reads as a broken product rather than as a missing connector.
    //
    // Each image capability borrows the credentials of a chat connector, so the
    // presence of that connector's models is the signal: it is the same
    // credential image-service will resolve when the request arrives.
    for (const image of IMAGE_CAPABILITIES) {
      const connectorModels = groups.get(image.requiresConnector);
      if (connectorModels === undefined) {
        continue;
      }
      // The connector's own catalog already lists its image models (typed by id
      // with the image badge), so the built-in entry is only a fallback.
      if (connectorModels.some((m) => m.capabilities?.includes(ModelCapabilityBadge.ImageOutput))) {
        continue;
      }
      result.push({
        provider: image.provider,
        label: PROVIDER_LABELS[image.provider] ?? image.provider,
        models: [
          {
            provider: image.provider,
            model: image.model,
            displayName: image.displayName,
            capabilities: [ModelCapabilityBadge.ImageOutput],
          },
        ],
      });
    }

    result.sort((a, b) => {
      if (a.provider === 'local-ollama') {
        return -1;
      }
      if (b.provider === 'local-ollama') {
        return 1;
      }
      if (a.provider === 'local-llamacpp') {
        return -1;
      }
      if (b.provider === 'local-llamacpp') {
        return 1;
      }
      return a.label.localeCompare(b.label);
    });

    return result;
  }, [models, localModels, frontierEntries, isLocked, getCostInfo, lookupSize, t, locale]);

  const localGroups = useMemo(
    () => localOnlyModelGroups(local.availability, PROVIDER_LABELS, isLocked),
    [local.availability, isLocked],
  );
  // Models over the plan's threshold are not listed (ADR-350). Filtered last, so a connector whose models are
  // all hidden still counts as configured above.
  const shownGroups = useMemo(
    () => withoutHiddenModels(localOnly ? localGroups : groupedModels, isHidden),
    [localOnly, localGroups, groupedModels, isHidden],
  );
  if (localOnly) {
    return { groupedModels: shownGroups, isLoading: local.isLoading };
  }

  return {
    groupedModels: shownGroups,
    isLoading: isLoadingCloud || isLoadingLocal || frontierQuery.isLoading,
  };
}
