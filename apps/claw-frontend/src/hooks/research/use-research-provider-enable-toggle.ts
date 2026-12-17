import { useState } from 'react';

import { researchProviderSaveErrorKey } from '@/utilities/research-provider-edit.utility';

import { useUpdateResearchProvider } from './use-research-providers';

/** Switch one provider on or off in one click. A second click while the save runs is ignored. */
export function useResearchProviderEnableToggle(id: string): {
  toggle: (enabled: boolean) => Promise<void>;
  isPending: boolean;
  errorKey: string | null;
} {
  const update = useUpdateResearchProvider();
  const [errorKey, setErrorKey] = useState<string | null>(null);
  return {
    toggle: async (enabled) => {
      if (update.isPending) {
        return;
      }
      setErrorKey(null);
      try {
        await update.mutateAsync({ id, body: { enabled } });
      } catch (error) {
        setErrorKey(researchProviderSaveErrorKey(error));
      }
    },
    isPending: update.isPending,
    errorKey,
  };
}
