'use client';

import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import {
  DEEP_SHARE_LIVE_POLL_MS,
  DEEP_SHARE_NOT_FOUND_STATUS,
  DEEP_SHARE_SETTLED_POLL_MS,
} from '@/constants/deep-research-share.constants';
import { DeepShareState } from '@/enums/deep-share-state.enum';
import { deepResearchShareRepository } from '@/repositories/research/deep-research-share.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import { ApiClientError } from '@/services/shared/api-client';
import type { UseDeepResearchSharedReportReturn } from '@/types/deep-research-share.types';

const isGone = (error: unknown): boolean =>
  error instanceof ApiClientError && error.status === DEEP_SHARE_NOT_FOUND_STATUS;

/** The shared report behind the token in this page's `#fragment`. */
export function useDeepResearchSharedReport(): UseDeepResearchSharedReportReturn {
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    const read = (): void => setToken(window.location.hash.slice(1));
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  const report = useQuery({
    queryKey: queryKeys.deepResearch.shared(token ?? ''),
    queryFn: () => deepResearchShareRepository.read(token ?? ''),
    enabled: token !== null && token !== '',
    gcTime: 0,
    retry: (count, error) => !isGone(error) && count < 2,
    refetchInterval: (state) => {
      if (isGone(state.state.error)) {
        return false;
      }
      const view = state.state.data;
      return view?.state === DeepShareState.FINISHED || view?.state === DeepShareState.STOPPED
        ? DEEP_SHARE_SETTLED_POLL_MS
        : DEEP_SHARE_LIVE_POLL_MS;
    },
  });
  // A link stopped while the page is open: what was shown before is dropped.
  const isNotFound = token === '' || isGone(report.error);
  return {
    token: token ?? '',
    view: isNotFound ? null : (report.data ?? null),
    isLoading: token === null || report.isLoading,
    isNotFound,
    isError: report.isError && !isNotFound,
  };
}
