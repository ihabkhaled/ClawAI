import { useQuery } from '@tanstack/react-query';

import { MODEL_ACCESS_STALE_MS } from '@/constants/model-picker.constants';
import { chatRepository } from '@/repositories/chat/chat.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { EffortModel, EffortOptions } from '@/types/composer-effort.types';

/** Whether the effort choice is on, and which levels the picked model takes. Undefined until known. */
export function useEffortOptions(
  target: EffortModel | null | undefined,
): EffortOptions | undefined {
  const model = target ?? null;
  const { data } = useQuery({
    queryKey: queryKeys.chat.effortOptions(model?.provider ?? '', model?.model ?? ''),
    queryFn: () => chatRepository.getEffortOptions(model),
    staleTime: MODEL_ACCESS_STALE_MS,
  });
  return data;
}
