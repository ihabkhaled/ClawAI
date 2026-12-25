import { useQuery } from '@tanstack/react-query';

import { useTranslation } from '@/lib/i18n';
import { plansRepository } from '@/repositories/admin/plans.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { PriceNoticeLine } from '@/types';
import { priceNoticeLines } from '@/utilities/price-notice.utility';

export function usePriceNoticeStatus(): { lines: PriceNoticeLine[]; isError: boolean } {
  const { t, locale } = useTranslation();
  const query = useQuery({
    queryKey: queryKeys.adminPlans.priceNotice(),
    queryFn: () => plansRepository.priceNoticeStatus(),
    staleTime: 30_000,
  });
  return {
    lines: query.data ? priceNoticeLines(query.data, t, locale) : [],
    isError: query.isError,
  };
}
