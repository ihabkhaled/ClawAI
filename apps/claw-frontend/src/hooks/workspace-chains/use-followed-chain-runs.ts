import { useQueries } from '@tanstack/react-query';

import { queryKeys } from '@/repositories/shared/query-keys';
import { workspaceChainRepository } from '@/repositories/workspace/chain.repository';
import type { ChainRunPollState, ChainRunView } from '@/types';
import {
  chainRunPollInterval,
  mergeFollowedRuns,
  runningChainViews,
} from '@/utilities/workspace-chain.utility';

/** Row views that keep up with runs still going on the server after their request answered. */
export function useFollowedChainRuns(
  views: Record<string, ChainRunView>,
): Record<string, ChainRunView> {
  const results = useQueries({
    queries: runningChainViews(views).map((view) => ({
      queryKey: queryKeys.workspaceChains.runs(view.chainId),
      queryFn: () => workspaceChainRepository.listChainRuns(view.chainId),
      refetchInterval: ({ state }: { state: ChainRunPollState }) =>
        chainRunPollInterval(state, view.id),
    })),
  });
  return mergeFollowedRuns(
    views,
    results.flatMap((result) => result.data ?? []),
  );
}
