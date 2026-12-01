import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import {
  RESEARCH_COST_DEFAULT_DAYS,
  RESEARCH_COST_ROW_LIMIT,
} from '@/constants/research-governance.constants';
import { ResearchCostGroupBy } from '@/enums/research-governance.enum';
import { researchGovernanceRepository } from '@/repositories/research/research-governance.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseResearchCostReportReturn } from '@/types/research-governance.types';

/** What research cost, per user or per Thread, over the chosen number of days. */
export function useResearchCostReport(): UseResearchCostReportReturn {
  const [days, setDays] = useState(RESEARCH_COST_DEFAULT_DAYS);
  const [groupBy, setGroupBy] = useState(ResearchCostGroupBy.USER);
  const query = useQuery({
    queryKey: queryKeys.researchGovernance.costs({ days, groupBy }),
    queryFn: () => researchGovernanceRepository.costs({ days, groupBy }, RESEARCH_COST_ROW_LIMIT),
    placeholderData: keepPreviousData,
  });
  return {
    days,
    groupBy,
    setDays,
    setGroupBy,
    report: query.data ?? null,
    isLoading: query.isLoading,
    isError: query.isError,
  };
}
