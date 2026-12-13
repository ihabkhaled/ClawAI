import type {
  HighlightAdminSourceFetchUpdateRequest,
  HighlightSourceFetchQuality,
} from '@claw/shared-types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { highlightAdminRepository } from '@/repositories/highlights/highlight-admin.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { TranslateFunction } from '@/types';
import type {
  HighlightSourceFetchForm,
  HighlightSourceFetchNumberKey,
  UseAdminHighlightSourceFetchResult,
} from '@/types/highlight-source-fetch.types';
import { highlightRequestErrorMessage } from '@/utilities/highlight-format.utility';
import {
  hasHighlightSourceFetchProblem,
  highlightSourceFetchForm,
  highlightSourceFetchProblems,
  highlightSourceFetchQualityInForce,
  highlightSourceFetchRequest,
} from '@/utilities/highlight-source-fetch.utility';
import { showToast } from '@/utilities/toast.utility';

/**
 * The paid fetch service for YouTube links our server is refused on (ADR-302). The API token is
 * write-only: it lives only in this hook's state until saved, is never read back from the server,
 * never enters the query cache (the mutation keeps no variables) and is cleared after a save.
 */
export function useAdminHighlightSourceFetch(
  t: TranslateFunction,
): UseAdminHighlightSourceFetchResult {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.highlights.adminSourceFetch(),
    queryFn: () => highlightAdminRepository.getSourceFetch(),
  });
  const view = query.data ?? null;
  const [draft, setDraft] = useState<HighlightSourceFetchForm | null>(null);
  const [apiToken, setTypedToken] = useState('');
  const [isRemovingToken, setRemovingToken] = useState(false);
  const storedForm = highlightSourceFetchForm(view);
  const form = draft ?? storedForm;
  const problems = highlightSourceFetchProblems(form);
  const isLocked = view !== null && !view.encryptionReady;

  const testMutation = useMutation({
    gcTime: 0,
    mutationFn: () => highlightAdminRepository.testSourceFetch(),
  });

  const saveMutation = useMutation({
    // The variables carry the token: do not keep them once this page is gone.
    gcTime: 0,
    mutationFn: (input: HighlightAdminSourceFetchUpdateRequest) =>
      highlightAdminRepository.saveSourceFetch(input),
    onSuccess: () => {
      showToast.success({ title: t('common.success'), description: t('highlights.admin.saved') });
      setTypedToken('');
      setRemovingToken(false);
      setDraft(null);
      testMutation.reset();
      void client.invalidateQueries({ queryKey: queryKeys.highlights.adminSourceFetch() });
    },
    onError: (error: Error) =>
      showToast.error({
        title: t('common.error'),
        description: highlightRequestErrorMessage(error, t, 'highlights.admin.saveError'),
      }),
  });
  const canSave =
    view !== null &&
    !isLocked &&
    !hasHighlightSourceFetchProblem(problems) &&
    !saveMutation.isPending;

  return {
    view,
    isLoading: query.isLoading,
    isError: query.isError,
    form,
    problems,
    apiToken,
    isRemovingToken,
    isLocked,
    qualityInForce: highlightSourceFetchQualityInForce(form.quality, view?.maxSourceHeight ?? null),
    canSave,
    isSaving: saveMutation.isPending,
    canTest: view?.hasToken === true && view.encryptionReady && !testMutation.isPending,
    isTesting: testMutation.isPending,
    testResult: testMutation.data ?? null,
    testFailed: testMutation.isError,
    setEnabled: (value: boolean) =>
      setDraft((current) => ({ ...(current ?? storedForm), enabled: value })),
    setQuality: (value: HighlightSourceFetchQuality) =>
      setDraft((current) => ({ ...(current ?? storedForm), quality: value })),
    setNumber: (key: HighlightSourceFetchNumberKey, value: string) =>
      setDraft((current) => ({ ...(current ?? storedForm), [key]: value })),
    // A typed token and a removal never go together.
    setApiToken: (value: string) => {
      setTypedToken(value);
      if (value !== '') {
        setRemovingToken(false);
      }
    },
    toggleRemoveToken: () => {
      setTypedToken('');
      setRemovingToken(!isRemovingToken);
    },
    save: () => {
      if (canSave) {
        saveMutation.mutate(highlightSourceFetchRequest(form, apiToken, isRemovingToken));
      }
    },
    test: () => testMutation.mutate(),
  };
}
