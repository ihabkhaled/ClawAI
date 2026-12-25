import { useQuery } from '@tanstack/react-query';

import { HIGHLIGHT_FREE_PLAN_SLUG } from '@/constants/highlight-admin.constants';
import { creditRepository } from '@/repositories/credit/credit.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseFreeCreditNoticeInput } from '@/types/credit-hook.types';
import type { CreditNotice } from '@/types/credit-notice.types';

/** The billing page's notice: Free users only. "Charging is on" comes from the main switch alone. */
export function useFreeCreditNotice({
  planSlug,
  wallet,
}: UseFreeCreditNoticeInput): CreditNotice | null {
  const isFreeUser = planSlug === HIGHLIGHT_FREE_PLAN_SLUG && wallet?.adminBypass === false;
  const { data } = useQuery({
    queryKey: queryKeys.credit.notice(),
    queryFn: () => creditRepository.getNotice(),
    enabled: isFreeUser,
  });
  return isFreeUser ? (data ?? null) : null;
}
