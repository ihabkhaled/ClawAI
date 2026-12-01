import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { useTranslation } from '@/lib/i18n';
import { deepResearchRepository } from '@/repositories/research/deep-research.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type {
  DeepResearchWrite,
  UseDeepResearchAdminDataReturn,
} from '@/types/deep-research.types';
import { showToast } from '@/utilities/toast.utility';

/**
 * Reads the admin settings and writes them. An unreadable number never reaches the
 * server, and a failure shows a translated line, never server text.
 */
export function useDeepResearchAdminData(): UseDeepResearchAdminDataReturn {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const query = useQuery({
    queryKey: queryKeys.deepResearch.admin(),
    queryFn: () => deepResearchRepository.adminView(),
  });
  const write = useMutation({
    mutationFn: (input: DeepResearchWrite) => input.run(),
    onSuccess: async (_result, input) => {
      await client.invalidateQueries({ queryKey: queryKeys.deepResearch.all });
      input.done();
      showToast.success({ description: t('deepResearch.admin.saved') });
    },
    onError: () => setErrorKey('deepResearch.admin.saveFailed'),
  });
  const send = <T>(body: T | null, run: (value: T) => Promise<unknown>, done: () => void): void => {
    setErrorKey(body === null ? 'deepResearch.admin.invalid' : null);
    if (body !== null) {
      write.mutate({ run: () => run(body), done });
    }
  };
  return {
    view: query.data ?? null,
    isError: query.isError,
    isSaving: write.isPending,
    errorKey,
    save: (body, done) => send(body, (value) => deepResearchRepository.updateSettings(value), done),
    savePlan: (slug, body, done) =>
      send(body, (value) => deepResearchRepository.savePlan(slug, value), done),
    removePlan: (slug) =>
      send(
        slug,
        (value) => deepResearchRepository.removePlan(value),
        () => undefined,
      ),
  };
}
