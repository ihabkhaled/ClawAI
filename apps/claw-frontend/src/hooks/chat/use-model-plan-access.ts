import { useQuery } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';

import { MODEL_ACCESS_STALE_MS } from '@/constants/model-picker.constants';
import { chatRepository } from '@/repositories/chat/chat.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { ModelCostInfo } from '@/types';
import type { PlanAccessPair } from '@/types/model-access.types';
import { hashModelCatalogue } from '@/utilities/model-plan-access.utility';

// Which models the signed-in user's plan lets them pick, so the pickers can dim the rest.
//
// The answer comes from the server, which decides it with the same function the send path uses:
// the browser cannot repeat it (a model's cost class depends on name normalisation and price
// fallbacks that live in routing-service). Local picks are asked about too since 2026-11-30: a
// plan limits them like any other model. A failed lookup locks nothing: the send path still
// refuses, and a picker that dims every model because one request failed would be worse than
// one that does not dim.
export function useModelPlanAccess(models: ReadonlyArray<PlanAccessPair>): {
  isLocked: (provider: string, model: string) => boolean;
  isHidden: (provider: string, model: string) => boolean;
  getCostInfo: (provider: string, model: string) => ModelCostInfo;
} {
  const pairs = useMemo(
    () => models.map((model) => ({ provider: model.provider, model: model.modelKey })),
    [models],
  );
  const catalogueKey = useMemo(() => hashModelCatalogue(pairs), [pairs]);

  const { data } = useQuery({
    queryKey: queryKeys.chat.modelAccess(catalogueKey),
    queryFn: () => chatRepository.getModelAccess(pairs),
    enabled: pairs.length > 0,
    staleTime: MODEL_ACCESS_STALE_MS,
  });

  const lockedKeys = useMemo(
    () =>
      new Set(
        (data ?? [])
          .filter((entry) => !entry.allowed)
          .map((entry) => `${entry.provider}/${entry.model}`),
      ),
    [data],
  );

  const isLocked = useCallback(
    (provider: string, model: string): boolean => lockedKeys.has(`${provider}/${model}`),
    [lockedKeys],
  );
  const hiddenKeys = useMemo(
    () =>
      new Set(
        (data ?? [])
          .filter((entry) => entry.hidden === true)
          .map((entry) => `${entry.provider}/${entry.model}`),
      ),
    [data],
  );
  const isHidden = useCallback(
    (provider: string, model: string): boolean => hiddenKeys.has(`${provider}/${model}`),
    [hiddenKeys],
  );
  // Cost band + allowance cover are optional on every entry: absent means no mark and no dimming.
  const costByKey = useMemo(() => {
    const map = new Map<string, ModelCostInfo>();
    for (const entry of data ?? []) {
      if (entry.costClass !== undefined || entry.coveredByAllowance !== undefined) {
        map.set(`${entry.provider}/${entry.model}`, {
          costClass: entry.costClass,
          coveredByAllowance: entry.coveredByAllowance,
        });
      }
    }
    return map;
  }, [data]);

  const getCostInfo = useCallback(
    (provider: string, model: string): ModelCostInfo => costByKey.get(`${provider}/${model}`) ?? {},
    [costByKey],
  );
  return { isLocked, isHidden, getCostInfo };
}
