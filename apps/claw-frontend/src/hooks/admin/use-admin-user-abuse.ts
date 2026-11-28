import { useQuery } from '@tanstack/react-query';
import { useCallback } from 'react';

import { userAbuseRepository } from '@/repositories/admin/user-abuse.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseAdminUserAbuseReturn } from '@/types/admin-abuse.types';

/**
 * One account's abuse history (ADMIN_USERS_MANAGE). Always refetched when the dialog opens: an
 * administrator looking at a suspension wants the state now, not the one from five minutes ago.
 */
export function useAdminUserAbuse(userId: string): UseAdminUserAbuseReturn {
  const query = useQuery({
    queryKey: queryKeys.admin.userAbuse(userId),
    queryFn: () => userAbuseRepository.getAbuse(userId),
    staleTime: 0,
    retry: false,
  });
  const refetch = useCallback((): void => {
    void query.refetch();
  }, [query]);
  return { view: query.data, isLoading: query.isLoading, isError: query.isError, refetch };
}
