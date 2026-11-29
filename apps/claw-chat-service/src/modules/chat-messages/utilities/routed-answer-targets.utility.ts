import type { MessageRoutedData } from '../types/execution.types';
import type { LocalOnlyTarget } from '../types/local-only.types';
import { pickedModelCandidateChain } from './picked-model-fallback.utility';

/** Every model routing chose to ANSWER this turn: the selection, its fallbacks and substitutes. */
export function routedAnswerTargets(payload: MessageRoutedData): LocalOnlyTarget[] {
  const fallback =
    payload.fallbackProvider && payload.fallbackModel
      ? [{ provider: payload.fallbackProvider, model: payload.fallbackModel }]
      : [];
  return [...pickedModelCandidateChain(payload), ...fallback, ...(payload.fallbackChain ?? [])];
}
