import type { MessageRoutedData } from '../types/execution.types';
import type { LocalOnlyTarget } from '../types/local-only.types';
import { isOnPremiseModel } from './local-only-turn.utility';
import { pickedModelCandidateChain } from './picked-model-fallback.utility';

/**
 * Every model routing chose to ANSWER this turn: the selection, its fallbacks and substitutes. When the selected
 * model runs on this server, only other local ones count: a local-only turn answered by a local model must never
 * fall back to a cloud one.
 */
export function routedAnswerTargets(payload: MessageRoutedData): LocalOnlyTarget[] {
  const fallback =
    payload.fallbackProvider && payload.fallbackModel
      ? [{ provider: payload.fallbackProvider, model: payload.fallbackModel }]
      : [];
  const targets = [
    ...pickedModelCandidateChain(payload),
    ...fallback,
    ...(payload.fallbackChain ?? []),
  ];
  return isOnPremiseModel(payload.selectedProvider, payload.selectedModel)
    ? targets.filter((target) => isOnPremiseModel(target.provider, target.model))
    : targets;
}
