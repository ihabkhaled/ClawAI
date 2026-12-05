import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { queryKeys } from '@/repositories/shared/query-keys';

/**
 * Removes the listed channel videos when the picker closes (ADR-260). `gcTime: 0` alone does not:
 * the closed picker's hook stays mounted and keeps observing the query.
 */
export function useDropYoutubeVideosOnClose(isOpen: boolean): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!isOpen) {
      queryClient.removeQueries({ queryKey: queryKeys.highlights.youtubeVideosRoot() });
    }
  }, [isOpen, queryClient]);
}
