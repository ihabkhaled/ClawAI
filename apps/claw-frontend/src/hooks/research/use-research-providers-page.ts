import { useState } from 'react';

import { RESEARCH_PROVIDER_ERROR_KEYS } from '@/constants/research-provider-edit.constants';
import {
  INITIAL_RESEARCH_PROVIDER_FORM,
  RESEARCH_PROVIDER_DEFAULT_BASE_URLS,
} from '@/constants/research.constants';
import { usePermissions } from '@/hooks/auth/use-permissions';
import { useTranslation } from '@/lib/i18n';
import type {
  CreateResearchProviderRequest,
  ResearchProviderFormState,
  SanitizedResearchProvider,
  UseResearchProvidersPageReturn,
} from '@/types';
import { researchProviderSaveErrorKey } from '@/utilities/research-provider-edit.utility';

import { useResearchProviderEdit } from './use-research-provider-edit';
import { useResearchProviderList } from './use-research-provider-list';
import {
  useCreateResearchProvider,
  useDeleteResearchProvider,
  useResearchProviders,
  useTestResearchProvider,
} from './use-research-providers';

export function useResearchProvidersPage(): UseResearchProvidersPageReturn {
  const { t } = useTranslation();
  const { isAdmin } = usePermissions();
  const list = useResearchProviders();
  const view = useResearchProviderList(list.providers);
  const edit = useResearchProviderEdit(list.providers, !list.isLoading && !list.isError);
  const create = useCreateResearchProvider();
  const del = useDeleteResearchProvider();
  const test = useTestResearchProvider();

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [form, setForm] = useState<ResearchProviderFormState>(INITIAL_RESEARCH_PROVIDER_FORM);
  const [createError, setCreateError] = useState<string | null>(null);
  const [lastTestMessage, setLastTestMessage] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<SanitizedResearchProvider | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const setFormField: UseResearchProvidersPageReturn['setFormField'] = (key, value) => {
    setForm((prev) => {
      if (key === 'kind') {
        const nextKind = value as ResearchProviderFormState['kind'];
        const currentDefault = RESEARCH_PROVIDER_DEFAULT_BASE_URLS[prev.kind];
        return {
          ...prev,
          kind: nextKind,
          baseUrl:
            prev.baseUrl === currentDefault || prev.baseUrl.trim().length === 0
              ? RESEARCH_PROVIDER_DEFAULT_BASE_URLS[nextKind]
              : prev.baseUrl,
        };
      }
      return { ...prev, [key]: value };
    });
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

  const handleTest = (id: string): void => {
    test.mutate(id, {
      onSuccess: (result) =>
        setLastTestMessage(
          result.healthy
            ? t('researchProviderEdit.testOk', { ms: result.latencyMs })
            : t('researchProviderEdit.testFail'),
        ),
      onError: () => setLastTestMessage(t('researchProviderEdit.testFail')),
    });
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
    openCreate: () => {
      setCreateError(null);
      setIsCreateOpen(true);
    },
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
    isTestPending: test.isPending,
    lastTestMessage,
    actionError,
    handleSubmit,
    handleTest,
  };
}
