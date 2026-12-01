import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { SPEECH_COST_DEFAULT_DAYS } from '@/constants/speech-cost.constants';
import { useTranslation } from '@/lib/i18n';
import { speechCostAdminRepository } from '@/repositories/admin/speech-cost-admin.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseAdminSpeechCostsResult } from '@/types/speech-cost.types';
import { toSpeechCostCards, toSpeechCostTables } from '@/utilities/speech-cost.utility';

/** Controller for /admin/speech-costs. Read once per period: a cost report is not polled. */
export function useAdminSpeechCosts(): UseAdminSpeechCostsResult {
  const { t, locale } = useTranslation();
  const [days, setDays] = useState(SPEECH_COST_DEFAULT_DAYS);
  const query = useQuery({
    queryKey: queryKeys.speechCosts.report(days),
    queryFn: () => speechCostAdminRepository.getReport(days),
    placeholderData: keepPreviousData,
  });
  const report = query.data;
  const { refetch } = query;

  return {
    t,
    days,
    setDays,
    cards: report === undefined ? [] : toSpeechCostCards(report.totals, t, locale),
    tables:
      report === undefined || report.totals.calls === 0
        ? []
        : toSpeechCostTables(report, t, locale),
    isEmpty: report !== undefined && report.totals.calls === 0,
    isLoading: query.isLoading,
    isError: query.isError,
    retry: () => void refetch(),
  };
}
