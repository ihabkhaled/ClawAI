import { FrontierDownloadStatus } from '@/enums/local-frontier.enum';
import type { ConnectorModel, LocalModel } from '@/types';
import type { FrontierCatalogEntry } from '@/types/local-frontier.types';
import type { LocalModelsAvailability } from '@/types/local-model-availability.types';
import type { PlanAccessPair } from '@/types/model-access.types';

/** An installed Ollama model as a send names it (`latest` is left off, as the pickers do). */
export function localOllamaModelName(model: { name: string; tag?: string | null }): string {
  const tag = model.tag ?? '';
  return tag !== '' && tag !== 'latest' ? `${model.name}:${tag}` : model.name;
}

/**
 * Every model a picker may show, as pairs for the plan check: connector models, installed local
 * ones, downloaded llama.cpp files and, in a local-only conversation, the server's own list.
 */
export function planAccessPairs(
  connector: readonly ConnectorModel[],
  local: readonly LocalModel[],
  frontier: readonly FrontierCatalogEntry[],
  availability: LocalModelsAvailability | null,
): PlanAccessPair[] {
  const pairs: PlanAccessPair[] = [
    ...connector.map((model) => ({ provider: model.provider, modelKey: model.modelKey })),
    ...local
      .filter((model) => model.isInstalled)
      .map((model) => ({ provider: 'local-ollama', modelKey: localOllamaModelName(model) })),
    ...frontier
      .filter((entry) => entry.downloadStatus === FrontierDownloadStatus.READY)
      .map((entry) => ({ provider: 'local-llamacpp', modelKey: `${entry.name}:${entry.tag}` })),
    ...(availability?.models ?? []).map((entry) => ({
      provider: entry.provider,
      modelKey: entry.model,
    })),
  ];
  const unique = new Map(pairs.map((pair) => [`${pair.provider}/${pair.modelKey}`, pair]));
  return [...unique.values()];
}
