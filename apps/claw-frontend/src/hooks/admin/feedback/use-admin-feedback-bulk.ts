import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { useTranslation } from '@/lib/i18n';
import { feedbackAdminRepository } from '@/repositories/feedback/feedback-admin.repository';
import type { AdminFeedbackSelection } from '@/types/feedback-props.types';
import { showToast } from '@/utilities/toast.utility';

export function useAdminFeedbackBulk(selection: AdminFeedbackSelection) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [targetStatus, setTargetStatus] = useState('');

  const mutation = useMutation({
    mutationFn: (input: { ids: string[]; status: string }) =>
      feedbackAdminRepository.bulkUpdateStatus(input.ids, input.status),
    onSuccess: ({ changed, failed }) => {
      if (failed.length === 0) {
        showToast.success({ description: t('feedback.admin.bulk.changed', { changed }) });
      } else {
        showToast.error({
          description: t('feedback.admin.bulk.partial', { changed, failed: failed.length }),
        });
      }
      selection.clear();
      setTargetStatus('');
      void queryClient.invalidateQueries({ queryKey: ['admin-feedback-list'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-feedback-stats'] });
    },
    onError: (error) =>
      showToast.apiError(error, t('feedback.admin.bulk.failed'), { translate: t }),
  });

  return {
    targetStatus,
    setTargetStatus,
    apply: (): void => mutation.mutate({ ids: selection.selectedIds, status: targetStatus }),
    isApplying: mutation.isPending,
  };
}
