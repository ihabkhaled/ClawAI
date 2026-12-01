import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';

import { useTranslation } from '@/lib/i18n';
import { researchGovernanceRepository } from '@/repositories/research/research-governance.repository';
import type {
  SaveResearchPlanLimitRequest,
  UseResearchPlanMutationsReturn,
} from '@/types/research-governance.types';
import { researchGovernanceSaveErrorKey } from '@/utilities/research-governance.utility';
import { showToast } from '@/utilities/toast.utility';

import { useRefreshResearchGovernance } from './use-research-governance';

/** Saving and removing one plan's research row. A failure is a translated line, never server text. */
export function useResearchPlanMutations(
  onSaved: (planSlug: string) => void,
): UseResearchPlanMutationsReturn {
  const { t } = useTranslation();
  const refresh = useRefreshResearchGovernance();
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const onError = (error: Error): void => setErrorKey(researchGovernanceSaveErrorKey(error));
  const done = async (planSlug: string): Promise<void> => {
    await refresh();
    setErrorKey(null);
    onSaved(planSlug);
    showToast.success({ description: t('researchGovernance.saved') });
  };
  const save = useMutation({
    mutationFn: (input: { planSlug: string; body: SaveResearchPlanLimitRequest }) =>
      researchGovernanceRepository.savePlan(input.planSlug, input.body),
    onSuccess: (_view, input) => done(input.planSlug),
    onError,
  });
  const remove = useMutation({
    mutationFn: (planSlug: string) => researchGovernanceRepository.removePlan(planSlug),
    onSuccess: (_result, planSlug) => done(planSlug),
    onError,
  });
  return {
    errorKey,
    setErrorKey,
    savingSlug: save.isPending ? (save.variables?.planSlug ?? null) : null,
    save: save.mutate,
    remove: remove.mutate,
  };
}
