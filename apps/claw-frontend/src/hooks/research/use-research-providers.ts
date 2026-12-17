import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { researchRepository } from '@/repositories/research/research.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type {
  CreateResearchProviderRequest,
  ProviderHealthResult,
  ResearchProviderChoice,
  SanitizedResearchProvider,
} from '@/types';
import type { UpdateResearchProviderVariables } from '@/types/research-provider-edit.types';

/**
 * The research picker's providers, for every research user: id, name and kind only. The full list is admin only, so
 * the composer never reads it (the admin screen uses `useResearchProviderAdminList`).
 */
export function useResearchProviders(): {
  providers: ResearchProviderChoice[];
  isLoading: boolean;
  isError: boolean;
  error: Error | null;
} {
  const query = useQuery({
    queryKey: queryKeys.researchProviders.choices(),
    queryFn: () => researchRepository.listProviderChoices(),
    staleTime: 30_000,
  });
  return {
    providers: query.data ?? [],
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error as Error | null,
  };
}

/** The admin screen's list: full rows, administrators only. */
export function useResearchProviderAdminList(): {
  providers: SanitizedResearchProvider[];
  isLoading: boolean;
  isError: boolean;
  error: Error | null;
} {
  const query = useQuery({
    queryKey: queryKeys.researchProviders.list(),
    queryFn: () => researchRepository.listProviders(),
    staleTime: 30_000,
  });
  return {
    providers: query.data ?? [],
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error as Error | null,
  };
}

export function useCreateResearchProvider(): {
  mutateAsync: (data: CreateResearchProviderRequest) => Promise<SanitizedResearchProvider>;
  isPending: boolean;
  error: Error | null;
} {
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: (data: CreateResearchProviderRequest) => researchRepository.createProvider(data),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.researchProviders.all });
    },
  });
  return { mutateAsync: m.mutateAsync, isPending: m.isPending, error: m.error as Error | null };
}

export function useUpdateResearchProvider(): {
  mutateAsync: (variables: UpdateResearchProviderVariables) => Promise<SanitizedResearchProvider>;
  isPending: boolean;
} {
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: ({ id, body }: UpdateResearchProviderVariables) =>
      researchRepository.updateProvider(id, body),
    // Settled, not only success: a 404 (deleted by someone else) must refresh the list too.
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.researchProviders.all });
    },
  });
  return { mutateAsync: m.mutateAsync, isPending: m.isPending };
}

export function useDeleteResearchProvider(): {
  mutateAsync: (id: string) => Promise<void>;
  isPending: boolean;
} {
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: (id: string) => researchRepository.deleteProvider(id),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.researchProviders.all });
    },
  });
  return { mutateAsync: m.mutateAsync, isPending: m.isPending };
}

export function useTestResearchProvider(): {
  mutate: (
    id: string,
    options?: { onSuccess?: (result: ProviderHealthResult) => void; onError?: () => void },
  ) => void;
  isPending: boolean;
  lastResult: ProviderHealthResult | undefined;
} {
  const m = useMutation({
    mutationFn: (id: string) => researchRepository.testProvider(id),
  });
  return {
    mutate: (id, options) => m.mutate(id, options),
    isPending: m.isPending,
    lastResult: m.data,
  };
}
