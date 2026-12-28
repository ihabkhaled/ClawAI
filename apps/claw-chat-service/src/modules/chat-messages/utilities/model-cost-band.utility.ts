import { ModelCostClass } from '@claw/shared-types';

import { OLLAMA_CONNECTOR_PROVIDER } from '../../../common/constants/execution.constants';
import { OLLAMA_CLOUD_PROVIDER } from '../../../common/constants/research-gate.constants';
import { costClassKey } from './model-cost-class-key.utility';

/**
 * The price-list pairs to ask for beside the gate's own. The Ollama connector is
 * hosted and its published prices are listed under `OLLAMA_CLOUD`; routing's
 * `OLLAMA` rows are the free local runtime, so asking only there called a priced
 * cloud model FREE.
 */
export function ollamaCloudPricePairs(
  models: ReadonlyArray<{ provider: string; model: string }>,
): Array<{ provider: string; model: string }> {
  return models
    .filter(({ provider }) => provider === OLLAMA_CONNECTOR_PROVIDER)
    .map(({ model }) => ({ provider: OLLAMA_CLOUD_PROVIDER, model }));
}

/**
 * The band the picker SHOWS. Display only: the plan gate keeps reading `gateClass`.
 * A connector model nobody has priced shows no band rather than FREE.
 */
export function shownCostClass(
  provider: string,
  model: string,
  gateClass: ModelCostClass | null | undefined,
  classes: ReadonlyMap<string, ModelCostClass | null>,
): ModelCostClass | undefined {
  if (provider !== OLLAMA_CONNECTOR_PROVIDER) return gateClass ?? undefined;
  const listed = classes.get(costClassKey(OLLAMA_CLOUD_PROVIDER, model));
  if (listed) return listed;
  return gateClass === ModelCostClass.FREE ? undefined : (gateClass ?? undefined);
}
