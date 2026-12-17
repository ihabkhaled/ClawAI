import { useState } from 'react';

import type {
  ResearchProviderTemplate,
  ResearchProviderTemplateForm,
  ResearchProviderTryResult,
  UseResearchTemplateDialogReturn,
} from '@/types/research-provider-template.types';
import {
  buildCreateFromTemplate,
  EMPTY_TEMPLATE_FORM,
  formForTemplate,
  mappingJsonError,
  researchTemplateErrorKey,
} from '@/utilities/research-provider-template.utility';

import { useCreateFromTemplate, useTryProvider } from './use-research-provider-templates';

/** Simple mode: template, name, key. Saving creates the row, then tries it once with a fixed sentence. */
export function useResearchTemplateDialog(
  templates: readonly ResearchProviderTemplate[],
): UseResearchTemplateDialogReturn {
  const create = useCreateFromTemplate();
  const tryProvider = useTryProvider();
  const [form, setForm] = useState<ResearchProviderTemplateForm>(EMPTY_TEMPLATE_FORM);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [tryResult, setTryResult] = useState<ResearchProviderTryResult | null>(null);
  const template = templates.find((candidate) => candidate.id === form.templateId);

  const chooseTemplate = (id: string): void => {
    const next = templates.find((candidate) => candidate.id === id);
    if (next !== undefined) {
      setForm((previous) => formForTemplate(next, previous));
    }
  };

  const submit = async (): Promise<void> => {
    if (create.isPending || template === undefined) {
      return;
    }
    const mappingError = mappingJsonError(form.mappingJson);
    if (mappingError !== null) {
      setErrorKey(mappingError);
      return;
    }
    setErrorKey(null);
    try {
      const created = await create.mutateAsync(buildCreateFromTemplate(form));
      // The key leaves the form the moment it is saved.
      setForm((previous) => ({ ...previous, apiKey: '' }));
      setTryResult(await tryProvider.mutateAsync(created.id));
    } catch (error) {
      setErrorKey(researchTemplateErrorKey(error));
    }
  };

  return {
    form,
    template,
    setField: (key, value) => setForm((previous) => ({ ...previous, [key]: value })),
    chooseTemplate,
    submit,
    isSaving: create.isPending,
    isTrying: tryProvider.isPending,
    canSubmit: template !== undefined && form.name.trim().length > 0 && tryResult === null,
    errorKey,
    tryResult,
    reset: () => {
      setForm(EMPTY_TEMPLATE_FORM);
      setErrorKey(null);
      setTryResult(null);
    },
  };
}
