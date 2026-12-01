import { useMemo } from 'react';

import { useAvailableModels } from '@/hooks/chat/use-available-models';
import type { PlatformModelCatalog } from '@/types/platform-model.types';
import { platformModelCatalog } from '@/utilities/platform-model-chain.utility';

/** The chat picker's model list, for the admin screens that choose platform-paid models. */
export function usePlatformModelCatalog(): PlatformModelCatalog {
  const { groupedModels, isLoading } = useAvailableModels();
  return useMemo(() => platformModelCatalog(groupedModels, isLoading), [groupedModels, isLoading]);
}
