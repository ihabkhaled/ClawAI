'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { ROUTES } from '@/constants';
import { useIsPasswordChangePending } from '@/hooks/auth/use-is-password-change-pending';
import { useAppPathname } from '@/hooks/common/use-app-pathname';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { User } from '@/types';

/**
 * True while the portal must not draw the requested page: the account has to change its password and
 * this is another page, whose queries would all be refused. Also brings the cached profile in line
 * when the flag arrived from a refused request, so the redirect guard sees it, and reads it again.
 */
export function usePasswordChangeHold(): boolean {
  const isPending = useIsPasswordChangePending();
  const pathname = useAppPathname();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!isPending) {
      return;
    }
    queryClient.setQueryData<User | undefined>(queryKeys.auth.me, (current) =>
      current === undefined ? current : { ...current, mustChangePassword: true },
    );
    void queryClient.invalidateQueries({ queryKey: queryKeys.auth.me });
  }, [isPending, queryClient]);

  return isPending && !pathname.endsWith(ROUTES.CHANGE_PASSWORD);
}
