import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

import { queryKeys } from '@/repositories/shared/query-keys';

/** "Reload" after a conflict: fetch the scope again and close the dialog, so the next edit starts from the new version. */
export function useReloadRegistrySettings(scope: string, onClose: () => void): () => void {
  const queryClient = useQueryClient();
  return useCallback((): void => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.admin.registrySettings(scope) });
    onClose();
  }, [onClose, queryClient, scope]);
}
