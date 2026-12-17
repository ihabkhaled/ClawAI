import { useEffect, useRef, useState } from 'react';

import type {
  ResearchTemplateEditForm,
  UseResearchTemplateEditReturn,
} from '@/types/research-provider-template.types';
import {
  buildTemplateUpdate,
  RESEARCH_TEMPLATE_ERROR_KEYS,
  researchTemplateErrorKey,
  templateEditValidationKey,
  toTemplateEditForm,
} from '@/utilities/research-provider-template.utility';

import { useTemplateDetail, useUpdateTemplate } from './use-research-provider-templates';

const EMPTY_FORM: ResearchTemplateEditForm = {
  label: '',
  description: '',
  baseUrl: '',
  timeoutMs: '',
  defaultPriority: '',
  costMicroUsdPerCall: '',
  deepResearchOnly: false,
  configJson: '',
};

/** The edit form of one template. Loads its config once, sends only what changed, ignores a second click while saving. */
export function useResearchTemplateEdit(id: string): UseResearchTemplateEditReturn {
  const { detail, isLoading } = useTemplateDetail(id, id !== '');
  const update = useUpdateTemplate();
  const [form, setForm] = useState<ResearchTemplateEditForm>(EMPTY_FORM);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const loadedFor = useRef('');
  const inFlight = useRef(false);

  useEffect(() => {
    if (detail !== undefined && loadedFor.current !== detail.id) {
      loadedFor.current = detail.id;
      setForm(toTemplateEditForm(detail));
    }
  }, [detail]);

  return {
    form,
    setField: (key, value) => setForm((prev) => ({ ...prev, [key]: value })),
    isLoading,
    isSaving: update.isPending,
    loadFailed: !isLoading && detail === undefined,
    errorKey,
    submit: async () => {
      if (detail === undefined || inFlight.current) {
        return false;
      }
      const invalid = templateEditValidationKey(form);
      if (invalid !== null) {
        setErrorKey(invalid);
        return false;
      }
      const body = buildTemplateUpdate(detail, form);
      if (Object.keys(body).length === 0) {
        setErrorKey(RESEARCH_TEMPLATE_ERROR_KEYS.nothingChanged);
        return false;
      }
      inFlight.current = true;
      setErrorKey(null);
      try {
        await update.mutateAsync({ id, body });
        return true;
      } catch (error) {
        setErrorKey(researchTemplateErrorKey(error));
        return false;
      } finally {
        inFlight.current = false;
      }
    },
  };
}
