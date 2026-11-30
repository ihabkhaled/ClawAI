import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { ADMIN_USER_ID_PATTERN } from '@/constants/feature-access.constants';
import { useTranslation } from '@/lib/i18n';
import type {
  AdminUsageLookupResult,
  UseAdminUsageLookupResult,
} from '@/types/admin-usage-lookup.types';
import type { TranslateFunction } from '@/types/i18n.types';

/**
 * The shared half of a per-user usage lookup: the typed id, one query per submitted id, and the
 * feature's own way of turning the answer into lines.
 */
export function useAdminUsageLookup<TAnswer>(input: {
  queryKey: (userId: string) => readonly unknown[];
  read: (userId: string) => Promise<TAnswer>;
  describe: (answer: TAnswer, t: TranslateFunction, locale: string) => AdminUsageLookupResult;
}): UseAdminUsageLookupResult {
  const { t, locale } = useTranslation();
  const [userIdText, setUserIdText] = useState('');
  const [submitted, setSubmitted] = useState<string | null>(null);
  const trimmed = userIdText.trim();
  const isInvalid = trimmed !== '' && !ADMIN_USER_ID_PATTERN.test(trimmed);
  const query = useQuery({
    queryKey: input.queryKey(submitted ?? ''),
    queryFn: () => input.read(submitted ?? ''),
    enabled: submitted !== null,
    retry: false,
  });

  return {
    t,
    userIdText,
    setUserIdText,
    canSearch: trimmed !== '' && !isInvalid,
    isInvalid,
    search: () => {
      if (trimmed === submitted) {
        void query.refetch();
      } else if (trimmed !== '' && !isInvalid) {
        setSubmitted(trimmed);
      }
    },
    isLoading: submitted !== null && query.isFetching,
    isError: submitted !== null && query.isError,
    result: query.data === undefined ? null : input.describe(query.data, t, locale),
  };
}
