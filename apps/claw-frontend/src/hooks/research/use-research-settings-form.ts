import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';

import { RESEARCH_GOVERNANCE_INVALID_KEY } from '@/constants/research-governance.constants';
import { useTranslation } from '@/lib/i18n';
import { researchGovernanceRepository } from '@/repositories/research/research-governance.repository';
import type {
  ResearchGovernanceView,
  ResearchSettingsDraft,
  UpdateResearchGovernanceRequest,
  UseResearchSettingsFormReturn,
} from '@/types/research-governance.types';
import {
  draftToSettingsRequest,
  levelsToDraft,
  researchGovernanceSaveErrorKey,
  settingsToDraft,
} from '@/utilities/research-governance.utility';
import { showToast } from '@/utilities/toast.utility';

import { useRefreshResearchGovernance } from './use-research-governance';

/** The depth table, level 5 switch and unit prices. The draft exists only once something was edited. */
export function useResearchSettingsForm(
  view: ResearchGovernanceView | null,
): UseResearchSettingsFormReturn {
  const { t } = useTranslation();
  const refresh = useRefreshResearchGovernance();
  const [edited, setEdited] = useState<ResearchSettingsDraft | null>(null);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const draft = edited ?? (view === null ? null : settingsToDraft(view.settings));
  const mutation = useMutation({
    mutationFn: (body: UpdateResearchGovernanceRequest) =>
      researchGovernanceRepository.update(body),
    onSuccess: async () => {
      await refresh();
      setEdited(null);
      showToast.success({ description: t('researchGovernance.saved') });
    },
    onError: (error: Error) => setErrorKey(researchGovernanceSaveErrorKey(error)),
  });
  const change = (patch: Partial<ResearchSettingsDraft>): void => {
    setErrorKey(null);
    setEdited(draft === null ? null : { ...draft, ...patch });
  };

  return {
    draft,
    isSaving: mutation.isPending,
    errorKey,
    isDirty: edited !== null,
    change,
    changeLevel: (index, patch) =>
      change({
        levels: draft?.levels.map((level, at) => (at === index ? { ...level, ...patch } : level)),
      }),
    changeSearchPrice: (kind, value) =>
      change({ searchPrices: { ...draft?.searchPrices, [kind]: value } }),
    resetLevels: () => change({ levels: levelsToDraft(view?.defaultLevelBudgets ?? []) }),
    save: () => {
      const body = draft === null ? null : draftToSettingsRequest(draft);
      setErrorKey(body === null ? RESEARCH_GOVERNANCE_INVALID_KEY : null);
      if (body !== null) {
        mutation.mutate(body);
      }
    },
  };
}
