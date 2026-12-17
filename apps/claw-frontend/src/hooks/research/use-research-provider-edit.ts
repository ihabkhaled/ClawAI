import { useRef, useState } from 'react';

import { RESEARCH_PROVIDER_ERROR_KEYS } from '@/constants/research-provider-edit.constants';
import type {
  ResearchProviderEditForm,
  SetResearchProviderEditField,
  UseResearchProviderEditReturn,
} from '@/types/research-provider-edit.types';
import type { ResearchProviderTemplate } from '@/types/research-provider-template.types';
import type { SanitizedResearchProvider } from '@/types/research.types';
import { templateOf } from '@/utilities/research-provider-admin.utility';
import {
  buildResearchProviderUpdate,
  researchProviderEditValidationKey,
  researchProviderSaveErrorKey,
  toResearchProviderEditForm,
} from '@/utilities/research-provider-edit.utility';

import { useUpdateResearchProvider } from './use-research-providers';

const EMPTY_FORM: ResearchProviderEditForm = {
  name: '',
  baseUrl: '',
  apiKey: '',
  enabled: true,
  priority: '',
  timeoutMs: '',
  allowlistDomains: '',
  blocklistDomains: '',
  engineId: '',
  mappingJson: '',
};

/**
 * The edit dialog. The provider is snapshotted when the dialog opens and the save sends only what
 * differs from that snapshot; a second click while a save runs is ignored; a provider that is gone
 * (deleted by someone else) is reported and cannot be saved.
 */
export function useResearchProviderEdit(
  providers: readonly SanitizedResearchProvider[],
  isListLoaded: boolean,
  templates: readonly ResearchProviderTemplate[] = [],
): UseResearchProviderEditReturn {
  const update = useUpdateResearchProvider();
  const [editing, setEditing] = useState<SanitizedResearchProvider | null>(null);
  const [form, setForm] = useState<ResearchProviderEditForm>(EMPTY_FORM);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [wasGone, setWasGone] = useState(false);
  const inFlight = useRef(false);

  const vanished =
    editing !== null && isListLoaded && !providers.some((provider) => provider.id === editing.id);
  const isGone = wasGone || vanished;
  const engines = editing === null ? [] : (templateOf(editing, templates)?.engines ?? []);

  const setField: SetResearchProviderEditField = (key, value) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const openEdit = (provider: SanitizedResearchProvider): void => {
    setEditing(provider);
    setForm(toResearchProviderEditForm(provider, templateOf(provider, templates)?.engines ?? []));
    setErrorKey(null);
    setWasGone(false);
  };

  const close = (): void => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setErrorKey(null);
    setWasGone(false);
  };

  const submit = async (): Promise<void> => {
    if (editing === null || inFlight.current || isGone) {
      return;
    }
    const invalid = researchProviderEditValidationKey(form, editing);
    if (invalid !== null) {
      setErrorKey(invalid);
      return;
    }
    const body = buildResearchProviderUpdate(editing, form, engines);
    if (Object.keys(body).length === 0) {
      setErrorKey(RESEARCH_PROVIDER_ERROR_KEYS.nothingChanged);
      return;
    }
    inFlight.current = true;
    setErrorKey(null);
    try {
      await update.mutateAsync({ id: editing.id, body });
      close();
    } catch (error) {
      const key = researchProviderSaveErrorKey(error);
      setWasGone(key === RESEARCH_PROVIDER_ERROR_KEYS.gone);
      setErrorKey(key);
    } finally {
      inFlight.current = false;
    }
  };

  return {
    editing,
    form,
    setField,
    openEdit,
    close,
    submit,
    isSaving: update.isPending,
    errorKey: isGone ? RESEARCH_PROVIDER_ERROR_KEYS.gone : errorKey,
    isGone,
    engines,
  };
}
