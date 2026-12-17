import { useState } from 'react';

import { RESEARCH_PROVIDER_ERROR_KEYS } from '@/constants/research-provider-edit.constants';
import { INITIAL_RESEARCH_PROVIDER_FORM } from '@/constants/research.constants';
import { usePermissions } from '@/hooks/auth/use-permissions';
import { useTranslation } from '@/lib/i18n';
import type {
  CreateResearchProviderRequest,
  ResearchProviderFormState,
  SanitizedResearchProvider,
  UseResearchProvidersPageReturn,
} from '@/types';
import { researchProviderSaveErrorKey } from '@/utilities/research-provider-edit.utility';
import { researchProviderDefaultBaseUrl } from '@/utilities/research-provider-kind.utility';

import { useResearchProviderEdit } from './use-research-provider-edit';
import { useResearchProviderKindDetails } from './use-research-provider-kinds';
import { useResearchProviderList } from './use-research-provider-list';
import { useResearchProviderTemplates } from './use-research-provider-templates';
import {
  useCreateResearchProvider,
  useDeleteResearchProvider,
  useResearchProviderAdminList,
} from './use-research-providers';

export function useResearchProvidersPage(): UseResearchProvidersPageReturn {
  const { t } = useTranslation();
  const { isAdmin } = usePermissions();
  const list = useResearchProviderAdminList();
  const served = useResearchProviderKindDetails(isAdmin);
  const view = useResearchProviderList(list.providers);
  const { templates } = useResearchProviderTemplates(isAdmin);
  const edit = useResearchProviderEdit(list.providers, !list.isLoading && !list.isError, templates);
  const create = useCreateResearchProvider();
  const del = useDeleteResearchProvider();

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [form, setForm] = useState<ResearchProviderFormState>(INITIAL_RESEARCH_PROVIDER_FORM);
  const [createError, setCreateError] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<SanitizedResearchProvider | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const setFormField: UseResearchProvidersPageReturn['setFormField'] = (key, value) => {
    setForm((prev) => {
      if (key === 'kind') {
        const nextKind = value as ResearchProviderFormState['kind'];
        const currentDefault = researchProviderDefaultBaseUrl(prev.kind, served.kinds);
        return {
          ...prev,
          kind: nextKind,
          baseUrl:
            prev.baseUrl === currentDefault || prev.baseUrl.trim().length === 0
              ? researchProviderDefaultBaseUrl(nextKind, served.kinds)
              : prev.baseUrl,
        };
      }
      return { ...prev, [key]: value };
    });
  };

  // The first served kind fills the empty form once the list is there (its address follows it).
  const firstKind = served.kinds[0];
  const openCreate = (): void => {
    setCreateError(null);
    setIsCreateOpen(true);
    if (form.kind === '' && firstKind !== undefined) {
      setForm((prev) => ({ ...prev, kind: firstKind.kind, baseUrl: firstKind.defaultBaseUrl }));
    }
  };

  const handleSubmit = async (): Promise<void> => {
    if (create.isPending) {
      return;
    }
    setCreateError(null);
    try {
      const body: CreateResearchProviderRequest = {
        kind: form.kind,
        name: form.name.trim(),
        baseUrl: form.baseUrl.trim(),
        secretConfig: form.apiKey.trim().length > 0 ? { apiKey: form.apiKey.trim() } : undefined,
      };
      await create.mutateAsync(body);
      setIsCreateOpen(false);
      setForm(INITIAL_RESEARCH_PROVIDER_FORM);
    } catch (error) {
      setCreateError(t(researchProviderSaveErrorKey(error)));
    }
  };

  const confirmDelete = async (): Promise<void> => {
    if (pendingDelete === null || del.isPending) {
      return;
    }
    setActionError(null);
    try {
      await del.mutateAsync(pendingDelete.id);
    } catch (error) {
      const key = researchProviderSaveErrorKey(error);
      // Already deleted by someone else: the list refreshes and the goal is met.
      if (key !== RESEARCH_PROVIDER_ERROR_KEYS.gone) {
        setActionError(t('researchProviderEdit.deleteFailed'));
      }
    } finally {
      setPendingDelete(null);
    }
  };

  return {
    t,
    canWrite: isAdmin,
    providers: list.providers,
    view,
    isLoading: list.isLoading,
    isError: list.isError,
    isCreateOpen,
    openCreate,
    kinds: served.kinds,
    closeCreate: () => setIsCreateOpen(false),
    form,
    setFormField,
    isCreatePending: create.isPending,
    createError,
    edit,
    pendingDelete,
    requestDelete: setPendingDelete,
    cancelDelete: () => setPendingDelete(null),
    confirmDelete,
    isDeletePending: del.isPending,
    templates,
    actionError,
    handleSubmit,
  };
}
