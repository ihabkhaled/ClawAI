import type { HighlightAdminPolicyUpdateRequest } from '@claw/shared-types';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { highlightAdminRepository } from '@/repositories/highlights/highlight-admin.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { TranslateFunction } from '@/types';
import { highlightRequestErrorMessage } from '@/utilities/highlight-format.utility';
import { showToast } from '@/utilities/toast.utility';

/** Save a new policy version or roll back. A 409 means someone saved first: reload. */
export function useAdminHighlightPolicySave(
  t: TranslateFunction,
  onSaved: () => void,
): {
  save: (input: HighlightAdminPolicyUpdateRequest) => void;
  rollback: (version: number) => void;
  isSaving: boolean;
} {
  const client = useQueryClient();
  const done = (): void => {
    showToast.success({ title: t('common.success'), description: t('highlights.admin.saved') });
    onSaved();
    void client.invalidateQueries({ queryKey: queryKeys.highlights.all });
  };
  const fail = (error: Error): void => {
    const isConflict = (error as { status?: number }).status === 409;
    if (isConflict) {
      void client.invalidateQueries({ queryKey: queryKeys.highlights.adminPolicy() });
    }
    showToast.error({
      title: t('common.error'),
      description: isConflict
        ? t('highlights.admin.conflict')
        : highlightRequestErrorMessage(error, t, 'highlights.admin.saveError'),
    });
  };
  const save = useMutation({
    mutationFn: (input: HighlightAdminPolicyUpdateRequest) =>
      highlightAdminRepository.savePolicy(input),
    onSuccess: done,
    onError: fail,
  });
  const rollback = useMutation({
    mutationFn: (version: number) => highlightAdminRepository.rollbackPolicy(version),
    onSuccess: done,
    onError: fail,
  });

  return {
    save: (input) => save.mutate(input),
    rollback: (version) => rollback.mutate(version),
    isSaving: save.isPending || rollback.isPending,
  };
}
