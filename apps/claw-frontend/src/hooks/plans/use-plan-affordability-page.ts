import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { UserRole } from '@/enums';
import { useCurrentUser } from '@/hooks/auth/use-current-user';
import { useAvailableModels } from '@/hooks/chat/use-available-models';
import { useTranslation } from '@/lib/i18n';
import { planAffordabilityRepository } from '@/repositories/admin/plan-affordability.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type {
  AffordabilityOverrides,
  AffordabilityRule,
  AffordabilityRuleDraft,
} from '@/types/plan-affordability.types';
import { showToast } from '@/utilities';
import { groupedModelsToPickerGroups } from '@/utilities/model-selector.utility';
import { draftToRule, invalidDraftFields } from '@/utilities/plan-affordability.utility';

const EMPTY_DRAFT: AffordabilityRuleDraft = { tokens: '', inputShare: '', periodDays: '' };

export function usePlanAffordabilityPage() {
  const { t, locale } = useTranslation();
  const { user } = useCurrentUser();
  const queryClient = useQueryClient();
  const { groupedModels, isLoading: isLoadingModels } = useAvailableModels();
  const [draft, setDraft] = useState<AffordabilityRuleDraft>(EMPTY_DRAFT);
  const [applied, setApplied] = useState<Partial<AffordabilityRule>>({});

  const [draftErrors, setDraftErrors] = useState<(keyof AffordabilityRuleDraft)[]>([]);

  const query = useQuery({
    queryKey: queryKeys.adminPlans.affordability(JSON.stringify(applied)),
    queryFn: () => planAffordabilityRepository.preview(applied),
    enabled: user?.role === UserRole.ADMIN,
    placeholderData: keepPreviousData,
  });

  const save = useMutation({
    mutationFn: ({ planId, overrides }: { planId: string; overrides: AffordabilityOverrides }) =>
      planAffordabilityRepository.saveOverrides(planId, overrides),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.adminPlans.all });
      showToast.success({ title: t('planAffordability.saved') });
    },
    onError: (error: Error) => {
      showToast.apiError(error, t('planAffordability.error'));
    },
  });

  return {
    t,
    locale,
    user,
    draft,
    setDraft,
    draftErrors,
    onPreview: (): void => {
      const invalid = invalidDraftFields(draft);
      setDraftErrors(invalid);
      // A wrong number is said, never silently replaced by the saved one.
      if (invalid.length === 0) {
        setApplied(draftToRule(draft));
      }
    },
    data: query.data,
    isLoading: query.isPending,
    isError: query.isError,
    groups: groupedModelsToPickerGroups(groupedModels),
    isLoadingModels,
    isSaving: save.isPending,
    onSave: (planId: string, overrides: AffordabilityOverrides): void =>
      save.mutate({ planId, overrides }),
  };
}
