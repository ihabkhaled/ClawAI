import { useQuery } from '@tanstack/react-query';

import { MODEL_ACCESS_STALE_MS } from '@/constants/model-picker.constants';
import { chatRepository } from '@/repositories/chat/chat.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseLocalModelAvailabilityResult } from '@/types/local-model-availability.types';

/** The local models a local-only conversation may use, and whether privacy-first can work. */
export function useLocalModelAvailability(enabled = true): UseLocalModelAvailabilityResult {
  const { data, isLoading } = useQuery({
    queryKey: queryKeys.chat.localModelAccess(),
    queryFn: () => chatRepository.getLocalModelAccess(),
    staleTime: MODEL_ACCESS_STALE_MS,
    retry: false,
    enabled,
  });
  return { availability: data ?? null, isLoading };
}
