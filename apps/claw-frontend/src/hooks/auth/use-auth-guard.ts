'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';

import { ROUTES } from '@/constants';
import { useSessionRestore } from '@/hooks/auth/use-session-restore';
import { useAuthStore } from '@/stores/auth.store';
import { logger } from '@/utilities';
import { localizeHref, parseLocaleFromPathname } from '@/utilities/locale.utility';
import { buildReturnTo } from '@/utilities/safe-return-route.utility';

export function useAuthGuard(): { isReady: boolean } {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const accessToken = useAuthStore((state) => state.accessToken);
  const [hydrated, setHydrated] = useState(false);

  // Wait for Zustand persist to hydrate from localStorage
  useEffect(() => {
    const unsub = useAuthStore.persist.onFinishHydration(() => {
      setHydrated(true);
    });
    // If already hydrated (happens on client-side navigation, not refresh)
    if (useAuthStore.persist.hasHydrated()) {
      setHydrated(true);
    }
    return unsub;
  }, []);

  // A reload keeps the account but not the token: get one back before showing anything.
  useSessionRestore(hydrated && isAuthenticated && !accessToken);

  // Only redirect after hydration is complete, and only once the session is really over.
  useEffect(() => {
    if (hydrated && !isAuthenticated) {
      logger.info({
        component: 'auth',
        action: 'guard-redirect',
        message: 'Unauthenticated user redirected to login',
      });
      const returnTo = buildReturnTo(pathname, searchParams.toString(), globalThis.location.hash);
      router.replace(
        localizeHref(
          `${ROUTES.LOGIN}?returnTo=${encodeURIComponent(returnTo)}`,
          parseLocaleFromPathname(pathname),
        ),
      );
    }
  }, [hydrated, isAuthenticated, pathname, router, searchParams]);

  return { isReady: hydrated && isAuthenticated && !!accessToken };
}
