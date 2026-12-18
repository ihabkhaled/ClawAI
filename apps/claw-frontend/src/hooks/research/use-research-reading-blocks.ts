import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import {
  RESEARCH_READING_BLOCK_EMPTY_FORM,
  RESEARCH_READING_BLOCK_HTTP_CONFLICT,
  RESEARCH_READING_BLOCK_QUERY_KEY,
} from '@/constants/research-catalog-tools.constants';
import { ResearchReadingBlockError } from '@/enums/research-reading-block-error.enum';
import { researchCatalogToolsRepository } from '@/repositories/research/research-catalog-tools.repository';
import { ApiClientError } from '@/services/shared/api-client';
import type { UseResearchReadingBlocksReturn } from '@/types/research-catalog-tools.types';

/** The admin block list: a domain here is refused by every reader at once. */
export function useResearchReadingBlocks(enabled: boolean): UseResearchReadingBlocksReturn {
  const queryClient = useQueryClient();
  const [values, setValues] = useState(RESEARCH_READING_BLOCK_EMPTY_FORM);
  const [error, setError] = useState<UseResearchReadingBlocksReturn['error']>(null);
  const query = useQuery({
    queryKey: [RESEARCH_READING_BLOCK_QUERY_KEY],
    queryFn: () => researchCatalogToolsRepository.listBlocks(),
    enabled,
  });
  const refresh = (): void => {
    void queryClient.invalidateQueries({ queryKey: [RESEARCH_READING_BLOCK_QUERY_KEY] });
  };
  const addMutation = useMutation({
    mutationFn: () =>
      researchCatalogToolsRepository.addBlock({
        domain: values.domain.trim(),
        reason: values.reason.trim(),
        ...(values.reference.trim() === '' ? {} : { reference: values.reference.trim() }),
      }),
    onSuccess: refresh,
  });
  const removeMutation = useMutation({
    mutationFn: (id: string) => researchCatalogToolsRepository.removeBlock(id),
    onSuccess: refresh,
  });

  return {
    blocks: query.data ?? [],
    isLoading: query.isLoading,
    isError: query.isError,
    values,
    setField: (key, value) => setValues((current) => ({ ...current, [key]: value })),
    canAdd: values.domain.trim() !== '' && values.reason.trim() !== '',
    isSaving: addMutation.isPending,
    error,
    add: async () => {
      setError(null);
      try {
        await addMutation.mutateAsync();
        setValues(RESEARCH_READING_BLOCK_EMPTY_FORM);
      } catch (failure) {
        setError(
          failure instanceof ApiClientError &&
            failure.status === RESEARCH_READING_BLOCK_HTTP_CONFLICT
            ? ResearchReadingBlockError.EXISTS
            : ResearchReadingBlockError.FAILED,
        );
      }
    },
    remove: async (block) => {
      setError(null);
      try {
        await removeMutation.mutateAsync(block.id);
      } catch {
        setError(ResearchReadingBlockError.FAILED);
      }
    },
  };
}
