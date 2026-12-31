import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { DeepReportTranslationStatus } from '@/enums/deep-research-report.enum';
import type { Locale } from '@/enums/locale.enum';
import { SUPPORTED_LOCALES } from '@/lib/i18n/i18n.constants';
import { deepResearchReportRepository } from '@/repositories/research/deep-research-report.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseDeepReportReturn } from '@/types/deep-research-report.types';
import { deepReportPollMs } from '@/utilities/deep-research-report.utility';

/** One finished report: which version and language are on screen, and the owner's edit of it. */
export function useDeepReport(
  jobId: string,
  written: string,
  isWritten = true,
): UseDeepReportReturn {
  const client = useQueryClient();
  const [version, setVersion] = useState<number | null>(null);
  const [locale, setLocale] = useState<Locale | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const viewKey = queryKeys.deepResearch.report(jobId);
  const view = useQuery({
    queryKey: viewKey,
    queryFn: () => deepResearchReportRepository.view(jobId),
    // The server refuses the versions of a report nobody wrote (409).
    enabled: isWritten,
  });
  const revision = view.data?.revision ?? 0;
  const chosenVersion = version ?? revision;
  const isCurrent = chosenVersion === revision;
  const older = useQuery({
    queryKey: queryKeys.deepResearch.reportVersion(jobId, chosenVersion),
    queryFn: () => deepResearchReportRepository.version(jobId, chosenVersion),
    enabled: !isCurrent,
  });
  const translationKey = queryKeys.deepResearch.reportTranslation(jobId, revision, locale ?? '');
  const translation = useQuery({
    queryKey: translationKey,
    queryFn: () => deepResearchReportRepository.translation(jobId, locale as Locale),
    enabled: locale !== null,
    refetchInterval: (query) => deepReportPollMs(query.state.data, query.state.dataUpdateCount),
  });
  const request = useMutation({
    mutationFn: (target: Locale) => deepResearchReportRepository.translate(jobId, target),
    onSuccess: (answer) =>
      client.setQueryData(
        queryKeys.deepResearch.reportTranslation(jobId, answer.revision, answer.locale),
        answer,
      ),
    onError: () => setErrorKey('deepResearchJobs.report.translateFailed'),
  });
  const saving = useMutation({
    mutationFn: (markdown: string) => deepResearchReportRepository.save(jobId, markdown, revision),
    onSuccess: (saved) => {
      client.setQueryData(viewKey, saved);
      setDraft(null);
      setVersion(null);
    },
    onError: () => setErrorKey('deepResearchJobs.report.saveFailed'),
  });
  const current = view.data?.markdown ?? written;
  const source = isCurrent ? current : (older.data?.markdown ?? current);
  const translated = isCurrent && locale !== null ? translation.data?.markdown : null;
  return {
    content: translated ?? source,
    revision,
    versions: [0, ...(view.data?.versions.map((entry) => entry.revision) ?? [])],
    chosenVersion,
    locale,
    canTranslate: isCurrent && view.data?.translationEnabled === true,
    isTranslating:
      request.isPending || translation.data?.status === DeepReportTranslationStatus.PENDING,
    isEditing: draft !== null,
    isSaving: saving.isPending,
    draft: draft ?? '',
    errorKey:
      errorKey ??
      (locale !== null && translation.data?.status === DeepReportTranslationStatus.FAILED
        ? 'deepResearchJobs.report.translateFailed'
        : null),
    chooseVersion: (next) => {
      setErrorKey(null);
      setLocale(null);
      setVersion(next);
    },
    chooseLocale: (value) => {
      const next = SUPPORTED_LOCALES.find((entry) => entry.locale === value)?.locale ?? null;
      setErrorKey(null);
      setLocale(next);
      if (next !== null) {
        request.mutate(next);
      }
    },
    startEdit: () => {
      setErrorKey(null);
      setLocale(null);
      setVersion(null);
      setDraft(current);
    },
    changeDraft: setDraft,
    cancelEdit: () => {
      setErrorKey(null);
      setDraft(null);
    },
    save: () => {
      if (draft !== null && draft.trim() !== '') {
        setErrorKey(null);
        saving.mutate(draft);
      }
    },
  };
}
