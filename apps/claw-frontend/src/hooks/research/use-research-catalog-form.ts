import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { RESEARCH_CATALOG_QUERY_KEY } from '@/constants/research-catalog.constants';
import { ResearchCatalogFormError } from '@/enums/research-catalog-form-error.enum';
import { researchCatalogRepository } from '@/repositories/research/research-catalog.repository';
import type {
  ResearchCatalogFormValues,
  ResearchCatalogSource,
  UseResearchCatalogFormReturn,
} from '@/types/research-catalog.types';
import {
  emptyResearchCatalogForm,
  researchCatalogFormToCreate,
  researchCatalogFormToUpdate,
  researchCatalogSourceToForm,
  validateResearchCatalogForm,
} from '@/utilities/research-catalog.utility';

/** Add / edit dialog state. A failed save keeps the dialog open with its text. */
export function useResearchCatalogForm(): UseResearchCatalogFormReturn {
  const queryClient = useQueryClient();
  const [isOpen, setIsOpen] = useState(false);
  const [editing, setEditing] = useState<ResearchCatalogSource | null>(null);
  const [values, setValues] = useState<ResearchCatalogFormValues>(emptyResearchCatalogForm());
  const [errorKey, setErrorKey] = useState<UseResearchCatalogFormReturn['errorKey']>(null);

  const save = useMutation({
    mutationFn: () =>
      editing === null
        ? researchCatalogRepository.create(researchCatalogFormToCreate(values))
        : researchCatalogRepository.update(editing.id, researchCatalogFormToUpdate(values)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [RESEARCH_CATALOG_QUERY_KEY] });
    },
  });

  const close = (): void => {
    setIsOpen(false);
    setErrorKey(null);
  };

  const submit = async (): Promise<void> => {
    const problem = validateResearchCatalogForm(values, editing !== null);
    setErrorKey(problem);
    if (problem !== null) {
      return;
    }
    try {
      await save.mutateAsync();
      close();
    } catch (error) {
      console.error('Research catalogue save failed', error);
      setErrorKey(ResearchCatalogFormError.SAVE_FAILED);
    }
  };

  return {
    isOpen,
    editing,
    values,
    errorKey,
    isSaving: save.isPending,
    openCreate: () => {
      setEditing(null);
      setValues(emptyResearchCatalogForm());
      setErrorKey(null);
      setIsOpen(true);
    },
    openEdit: (source) => {
      setEditing(source);
      setValues(researchCatalogSourceToForm(source));
      setErrorKey(null);
      setIsOpen(true);
    },
    close,
    setField: (key, value) => setValues((current) => ({ ...current, [key]: value })),
    submit,
  };
}
