'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import {
  DEEP_SHARE_DEFAULT_LIFETIME,
  DEEP_SHARE_NO_END,
  DEEP_SHARE_PATH,
} from '@/constants/deep-research-share.constants';
import { deepResearchShareRepository } from '@/repositories/research/deep-research-share.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseDeepResearchShareReturn } from '@/types/deep-research-share.types';

/** The owner's link of one job. The full address exists only right after it is made. */
export function useDeepResearchShare(jobId: string): UseDeepResearchShareReturn {
  const client = useQueryClient();
  const key = queryKeys.deepResearch.share(jobId);
  const [lifetime, setLifetime] = useState(DEEP_SHARE_DEFAULT_LIFETIME);
  const [isCopied, setIsCopied] = useState(false);
  const status = useQuery({
    queryKey: key,
    queryFn: () => deepResearchShareRepository.status(jobId),
  });
  const create = useMutation({
    mutationFn: () =>
      deepResearchShareRepository.create(
        jobId,
        lifetime === DEEP_SHARE_NO_END ? null : Number(lifetime),
      ),
    onSuccess: () => {
      setIsCopied(false);
      return client.invalidateQueries({ queryKey: key });
    },
  });
  const stop = useMutation({
    mutationFn: () => deepResearchShareRepository.stop(jobId),
    onSuccess: () => {
      create.reset();
      return client.invalidateQueries({ queryKey: key });
    },
  });
  const token = create.data?.token;
  const url = token === undefined ? null : `${window.location.origin}${DEEP_SHARE_PATH}#${token}`;
  return {
    status: status.data ?? null,
    url,
    lifetime,
    setLifetime,
    create: () => create.mutate(),
    stop: () => stop.mutate(),
    copy: () => {
      if (url !== null) {
        void navigator.clipboard.writeText(url).then(() => setIsCopied(true));
      }
    },
    isCopied,
    isPending: create.isPending || stop.isPending,
    isError: status.isError || create.isError || stop.isError,
  };
}
