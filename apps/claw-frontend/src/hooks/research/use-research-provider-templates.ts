import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { RESEARCH_TEMPLATE_STALE_MS } from '@/constants/research-provider-template.constants';
import { researchTemplateRepository } from '@/repositories/research/research-template.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type {
  CreateFromTemplateRequest,
  ResearchProviderTemplate,
  ResearchProviderTemplateDetail,
  ResearchProviderTryResult,
  ResearchProviderUsage,
  ResearchProviderVendorKeyResult,
  UpdateResearchTemplateRequest,
} from '@/types/research-provider-template.types';
import type { SanitizedResearchProvider } from '@/types/research.types';

export function useResearchProviderTemplates(enabled: boolean): {
  templates: ResearchProviderTemplate[];
  isLoading: boolean;
} {
  const query = useQuery({
    queryKey: queryKeys.researchProviders.templates(),
    queryFn: () => researchTemplateRepository.listTemplates(),
    staleTime: RESEARCH_TEMPLATE_STALE_MS,
    enabled,
  });
  return { templates: query.data ?? [], isLoading: query.isLoading };
}

/** Every mutation refreshes the provider lists, settled or not (a 404 means someone else changed it). */
function useRefreshingMutation<TVariables, TResult>(
  fn: (variables: TVariables) => Promise<TResult>,
): { mutateAsync: (variables: TVariables) => Promise<TResult>; isPending: boolean } {
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: fn,
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.researchProviders.all });
    },
  });
  return { mutateAsync: m.mutateAsync, isPending: m.isPending };
}

export function useCreateFromTemplate(): {
  mutateAsync: (body: CreateFromTemplateRequest) => Promise<SanitizedResearchProvider>;
  isPending: boolean;
} {
  return useRefreshingMutation((body: CreateFromTemplateRequest) =>
    researchTemplateRepository.createFromTemplate(body),
  );
}

export function useSetVendorKey(): {
  mutateAsync: (body: {
    vendor: string;
    apiKey: string;
    enableDefaults: boolean;
  }) => Promise<ResearchProviderVendorKeyResult>;
  isPending: boolean;
} {
  return useRefreshingMutation(
    (body: { vendor: string; apiKey: string; enableDefaults: boolean }) =>
      researchTemplateRepository.setVendorKey(body),
  );
}

export function useDuplicateProvider(): {
  mutateAsync: (v: {
    id: string;
    name: string;
    engineId?: string;
  }) => Promise<SanitizedResearchProvider>;
  isPending: boolean;
} {
  return useRefreshingMutation((v: { id: string; name: string; engineId?: string }) =>
    researchTemplateRepository.duplicate(v.id, {
      name: v.name,
      ...(v.engineId === undefined ? {} : { engineId: v.engineId }),
    }),
  );
}

export function useClearProviderCredit(): {
  mutateAsync: (id: string) => Promise<void>;
  isPending: boolean;
} {
  return useRefreshingMutation((id: string) => researchTemplateRepository.clearCredit(id));
}

export function useTryProvider(): {
  mutateAsync: (id: string, sample?: string) => Promise<ResearchProviderTryResult>;
  isPending: boolean;
} {
  const m = useMutation({
    mutationFn: (input: { id: string; sample?: string }) =>
      input.sample === undefined
        ? researchTemplateRepository.tryProvider(input.id)
        : researchTemplateRepository.tryProvider(input.id, input.sample),
  });
  return {
    mutateAsync: (id, sample) => m.mutateAsync(sample === undefined ? { id } : { id, sample }),
    isPending: m.isPending,
  };
}

/** Edit or switch off a template. The template list and the provider lists refresh after it. */
export function useUpdateTemplate(): {
  mutateAsync: (v: {
    id: string;
    body: UpdateResearchTemplateRequest;
  }) => Promise<ResearchProviderTemplate>;
  isPending: boolean;
} {
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: (v: { id: string; body: UpdateResearchTemplateRequest }) =>
      researchTemplateRepository.updateTemplate(v.id, v.body),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.researchProviders.all });
    },
  });
  return { mutateAsync: m.mutateAsync, isPending: m.isPending };
}

/** One template with its config, read when its edit dialog opens. */
export function useTemplateDetail(
  id: string,
  enabled: boolean,
): { detail: ResearchProviderTemplateDetail | undefined; isLoading: boolean } {
  const query = useQuery({
    queryKey: [...queryKeys.researchProviders.templates(), id],
    queryFn: () => researchTemplateRepository.getTemplate(id),
    enabled,
  });
  return { detail: query.data, isLoading: query.isLoading };
}

/** What else uses a provider, read when the Delete (archive) confirmation opens. */
export function useProviderUsage(
  id: string,
  enabled: boolean,
): { usage: ResearchProviderUsage | undefined; isLoading: boolean } {
  const query = useQuery({
    queryKey: queryKeys.researchProviders.usage(id),
    queryFn: () => researchTemplateRepository.usage(id),
    enabled,
  });
  return { usage: query.data, isLoading: query.isLoading };
}
