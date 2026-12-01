import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { HIGHLIGHT_DENIED_PLATFORMS_PATH } from '@/constants/highlight-admin.constants';
import { useAdminHighlightPolicyDraft } from '@/hooks/admin/highlights/use-admin-highlight-policy-draft';
import { useAdminHighlightPolicySave } from '@/hooks/admin/highlights/use-admin-highlight-policy-save';
import { usePlatformModelCatalog } from '@/hooks/admin/use-platform-model-catalog';
import { highlightAdminRepository } from '@/repositories/highlights/highlight-admin.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { TranslateFunction } from '@/types';
import type {
  HighlightPolicyProblem,
  UseAdminHighlightPolicyResult,
} from '@/types/highlight-admin.types';
import {
  buildHighlightPolicyConfig,
  highlightPolicyGlobalRows,
  highlightPolicyPlanSections,
  withHighlightPlanProblems,
  withHighlightRowProblems,
} from '@/utilities/highlight-admin.utility';
import {
  highlightAddedProblems,
  highlightPolicyAddedRows,
  withHighlightAddedSettings,
} from '@/utilities/highlight-policy-added.utility';
import { highlightPolicyProblems } from '@/utilities/highlight-policy-bounds.utility';
import { highlightPolicyEditors } from '@/utilities/highlight-policy-edit.utility';

/** The policy editor: switches, plans, limits, platform model chains, save and rollback. */
export function useAdminHighlightPolicy(t: TranslateFunction): UseAdminHighlightPolicyResult {
  const query = useQuery({
    queryKey: queryKeys.highlights.adminPolicy(),
    queryFn: () => highlightAdminRepository.getPolicy(),
  });
  const view = query.data ?? null;
  const modelCatalog = usePlatformModelCatalog();
  const edit = useAdminHighlightPolicyDraft(view);
  const [note, setNote] = useState('');
  const [rollbackVersion, setRollbackVersion] = useState('');
  const saving = useAdminHighlightPolicySave(t, () => {
    edit.reset();
    setNote('');
  });
  const { draft } = edit;
  const build =
    draft === null
      ? null
      : withHighlightAddedSettings(buildHighlightPolicyConfig(draft), draft.texts);
  const problems =
    build === null
      ? new Map<string, HighlightPolicyProblem>()
      : new Map([
          ...highlightPolicyProblems(build.config, view?.bounds),
          ...highlightAddedProblems(build.config, view?.bounds),
        ]);
  const isRefused = (build?.invalidPaths.length ?? 0) > 0 || problems.size > 0;
  const target = Number(rollbackVersion);

  return {
    ...highlightPolicyEditors(edit.change),
    isLoading: query.isLoading,
    isError: query.isError,
    version: view?.version ?? null,
    config: draft?.config ?? null,
    modelCatalog,
    globalRows:
      draft === null ? [] : withHighlightRowProblems(highlightPolicyGlobalRows(draft), problems),
    plans:
      draft === null ? [] : withHighlightPlanProblems(highlightPolicyPlanSections(draft), problems),
    addedRows: draft === null ? [] : highlightPolicyAddedRows(draft, view?.defaults, problems),
    planSlugs: Object.keys(draft?.config.plans ?? {}),
    deniedPlatforms:
      draft?.texts[HIGHLIGHT_DENIED_PLATFORMS_PATH] ??
      draft?.config.deniedPlatforms.join(', ') ??
      '',
    note,
    isDirty: edit.isDirty,
    hasInvalid: isRefused,
    isSaving: saving.isSaving,
    rollbackVersion,
    setNote,
    setRollbackVersion,
    save: () => {
      if (view !== null && build !== null && !isRefused && edit.isDirty) {
        const trimmed = note.trim();
        saving.save({
          baseVersion: view.version,
          config: build.config,
          ...(trimmed === '' ? {} : { note: trimmed }),
        });
      }
    },
    rollback: () => (Number.isInteger(target) && target > 0 ? saving.rollback(target) : undefined),
    retry: () => void query.refetch(),
  };
}
