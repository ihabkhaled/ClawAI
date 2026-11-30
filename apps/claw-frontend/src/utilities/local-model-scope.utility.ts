import { LOCAL_LAB_PROVIDERS, LOCAL_ONLY_ROUTING_MODES } from '@/constants/routing.constants';
import { RoutingMode } from '@/enums';
import type { GroupedModels, JudgeModelOption, ModelSelection } from '@/types';
import type { LocalModelsAvailability } from '@/types/local-model-availability.types';

export function routingModeOptions(
  modes: readonly RoutingMode[],
  isPrivacyFirstAvailable: boolean,
  current?: RoutingMode,
): RoutingMode[] {
  return modes.filter(
    (mode) => mode !== RoutingMode.PRIVACY_FIRST || isPrivacyFirstAvailable || mode === current,
  );
}

/** A local-only or privacy-first conversation: its labs stay on this server. */
export function isLocalOnlyRoutingMode(mode: string | null | undefined): boolean {
  return LOCAL_ONLY_ROUTING_MODES.some((value) => String(value) === mode);
}

/** `llama3` and `llama3:latest` name the same installed model. */
export function withDefaultTag(model: string): string {
  return model.includes(':') ? model : `${model}:latest`;
}

/** The server's local models as picker groups, locked where the plan refuses them. */
export function localOnlyModelGroups(
  availability: LocalModelsAvailability | null,
  labels: Readonly<Record<string, string>>,
  isLocked: (provider: string, model: string) => boolean,
): GroupedModels[] {
  const groups = new Map<string, ModelSelection[]>();
  for (const entry of availability?.models ?? []) {
    if (!LOCAL_LAB_PROVIDERS.has(entry.provider)) {
      continue;
    }
    const models = groups.get(entry.provider) ?? [];
    models.push({
      provider: entry.provider,
      model: entry.model,
      displayName: entry.model,
      isLocked: isLocked(entry.provider, entry.model),
    });
    groups.set(entry.provider, models);
  }
  return [...groups].map(([provider, models]) => ({
    provider,
    label: Object.entries(labels).find(([key]) => key === provider)?.[1] ?? provider,
    models,
  }));
}

/** The judge and critic choices of a local-only conversation: installed local models only. */
export function localOnlyJudgeOptions(
  options: readonly JudgeModelOption[],
  availability: LocalModelsAvailability | null,
): JudgeModelOption[] {
  const local = new Set(
    (availability?.models ?? [])
      .filter((entry) => LOCAL_LAB_PROVIDERS.has(entry.provider))
      .map((entry) => withDefaultTag(entry.model)),
  );
  return options.filter(
    (option) => option.value === null || local.has(withDefaultTag(option.value)),
  );
}
