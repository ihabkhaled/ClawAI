import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { ANSWER_EXPORT_OPTIONS } from '@/constants/answer-export.constants';
import type { DeepResearchExportFormat } from '@/enums/deep-research-jobs.enum';
import { useAnswerExport } from '@/hooks/chat/use-answer-export';
import { deepResearchRepository } from '@/repositories/research/deep-research.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type {
  DeepResearchExportTarget,
  DeepResearchListedJob,
  UseDeepResearchRowActionsReturn,
} from '@/types/deep-research-jobs.types';

/**
 * What a row of the jobs table can do: cancel a working job, delete one (after the person
 * confirms), and export a finished report as Markdown or PDF. Export reads the report on
 * demand and then goes through the same path as the chat's "Download as" menu.
 */
export function useDeepResearchRowActions(): UseDeepResearchRowActionsReturn {
  const client = useQueryClient();
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<DeepResearchListedJob | null>(null);
  const [fetchingId, setFetchingId] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [failedId, setFailedId] = useState<string | null>(null);
  const [target, setTarget] = useState<DeepResearchExportTarget | null>(null);
  const exporter = useAnswerExport(target?.content ?? '');
  const { exportAs } = exporter;

  const refresh = (): Promise<void> =>
    client.invalidateQueries({ queryKey: queryKeys.deepResearch.all });

  const cancel = useMutation({
    mutationFn: (jobId: string) => deepResearchRepository.cancel(jobId),
    onSuccess: refresh,
    onError: () => setErrorKey('deepResearchJobs.errors.cancel'),
  });
  const remove = useMutation({
    mutationFn: (jobId: string) => deepResearchRepository.remove(jobId),
    onSuccess: async () => {
      setPendingDelete(null);
      await refresh();
    },
    onError: () => {
      setPendingDelete(null);
      setErrorKey('deepResearchJobs.errors.delete');
    },
  });

  useEffect(() => {
    if (target !== null) {
      exportAs(target.option);
      setTarget(null);
    }
  }, [target, exportAs]);

  const exportJob = (jobId: string, format: DeepResearchExportFormat): void => {
    const option = ANSWER_EXPORT_OPTIONS.find((candidate) => candidate.extension === format);
    setErrorKey(null);
    setFailedId(null);
    if (option === undefined) {
      return;
    }
    setFetchingId(jobId);
    setActiveId(jobId);
    void (async (): Promise<void> => {
      try {
        const detail = await client.fetchQuery({
          queryKey: queryKeys.deepResearch.job(jobId),
          queryFn: () => deepResearchRepository.get(jobId),
          staleTime: 0,
        });
        const content = detail.reportMarkdown ?? '';
        if (content.trim() === '') {
          setFailedId(jobId);
          setErrorKey('deepResearchJobs.errors.noReport');
          return;
        }
        setTarget({ content, option });
      } catch {
        setFailedId(jobId);
        setErrorKey('deepResearchJobs.errors.export');
      } finally {
        setFetchingId(null);
      }
    })();
  };

  return {
    errorKey,
    cancellingId: cancel.isPending ? (cancel.variables ?? null) : null,
    deletingId: remove.isPending ? (remove.variables ?? null) : null,
    pendingDelete,
    askDelete: (job) => {
      setErrorKey(null);
      setPendingDelete(job);
    },
    dismissDelete: () => setPendingDelete(null),
    confirmDelete: () => {
      if (pendingDelete !== null) {
        remove.mutate(pendingDelete.id);
      }
    },
    cancel: (jobId) => {
      setErrorKey(null);
      cancel.mutate(jobId);
    },
    export: {
      exportingId: fetchingId ?? (exporter.pendingFormat === null ? null : activeId),
      failedId: failedId ?? (exporter.failed ? activeId : null),
      exportJob,
    },
  };
}
