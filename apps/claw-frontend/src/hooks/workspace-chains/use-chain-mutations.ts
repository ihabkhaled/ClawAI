import { useMutation, useQueryClient } from '@tanstack/react-query';

import { ApiErrorCode } from '@/enums/api-error-code.enum';
import { useTranslation } from '@/lib/i18n';
import { queryKeys } from '@/repositories/shared/query-keys';
import { workspaceChainRepository } from '@/repositories/workspace/chain.repository';
import type { ApiClientError } from '@/services/shared/api-client';
import type {
  CreateChainRequest,
  InstantiateChainTemplateRequest,
  UseCreateChainReturn,
  UseDraftChainFromNlReturn,
  UseInstantiateChainTemplateReturn,
  UseResumeChainRunReturn,
  UseRunChainReturn,
} from '@/types';
import { showToast } from '@/utilities/toast.utility';
import { isRunLeftInterrupted } from '@/utilities/workspace-chain.utility';

export function useInstantiateChainTemplate(): UseInstantiateChainTemplateReturn {
  const qc = useQueryClient();
  const mutation = useMutation({
    mutationFn: ({ key, data }: { key: string; data: InstantiateChainTemplateRequest }) =>
      workspaceChainRepository.instantiateTemplate(key, data),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.workspaceChains.all });
    },
  });
  return {
    mutateAsync: (input) => mutation.mutateAsync(input),
    isPending: mutation.isPending,
    error: mutation.error as Error | null,
  };
}

export function useRunChain(): UseRunChainReturn {
  const qc = useQueryClient();
  const mutation = useMutation({
    mutationFn: (chainId: string) => workspaceChainRepository.runChain(chainId),
    onSuccess: (_result, chainId) => {
      void qc.invalidateQueries({ queryKey: queryKeys.workspaceChains.runs(chainId) });
    },
  });
  return {
    mutateAsync: mutation.mutateAsync,
    isPending: mutation.isPending,
    error: mutation.error as Error | null,
  };
}

export function useResumeChainRun(): UseResumeChainRunReturn {
  const qc = useQueryClient();
  const { t } = useTranslation();
  const mutation = useMutation({
    mutationFn: ({ chainId, runId }: { chainId: string; runId: string }) =>
      workspaceChainRepository.resumeChainRun(chainId, runId),
    // A refused resume (another one got there first) also leaves the list out of date.
    onSettled: (_result, _error, { chainId }) => {
      void qc.invalidateQueries({ queryKey: queryKeys.workspaceChains.runs(chainId) });
    },
    onError: async (error: Error, { chainId, runId }) => {
      const isRefused = (error as ApiClientError).code === ApiErrorCode.RUN_NOT_RESUMABLE;
      const runs = isRefused
        ? await workspaceChainRepository.listChainRuns(chainId).catch(() => [])
        : [];
      if (isRunLeftInterrupted(runs, runId)) {
        showToast.error({ description: t('codeLabels.chainRun.interrupted') });
        return;
      }
      showToast.apiError(error, t('common.error'), { translate: t });
    },
  });
  return {
    mutateAsync: (input) => mutation.mutateAsync(input),
    isPending: mutation.isPending,
    error: mutation.error as Error | null,
  };
}

export function useDraftChainFromNl(): UseDraftChainFromNlReturn {
  const mutation = useMutation({
    mutationFn: (prompt: string) => workspaceChainRepository.draftFromNl(prompt),
  });
  return {
    mutateAsync: (prompt) => mutation.mutateAsync(prompt),
    isPending: mutation.isPending,
    error: mutation.error as Error | null,
  };
}

export function useCreateChain(): UseCreateChainReturn {
  const qc = useQueryClient();
  const mutation = useMutation({
    mutationFn: (data: CreateChainRequest) => workspaceChainRepository.create(data),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.workspaceChains.all });
    },
  });
  return {
    mutateAsync: (input) => mutation.mutateAsync(input),
    isPending: mutation.isPending,
    error: mutation.error as Error | null,
  };
}
