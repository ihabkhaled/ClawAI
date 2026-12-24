import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';

import { HighlightOauthCallbackState } from '@/enums/highlight.enum';
import type {
  HighlightOauthExchangeInput,
  HighlightOauthExchangeResult,
} from '@/types/highlight.types';
import { readHighlightOauthCallback } from '@/utilities/highlight-oauth.utility';

/**
 * A provider sends the browser here. The code and state are read once, removed from the address bar
 * at once, and posted once with the user's token. The exchange is a query, not a mutation: a query
 * keyed on the state is sent once even when React mounts the effect twice, and its result is not lost.
 */
export function useHighlightOauthExchange<T>({
  path,
  queryKey,
  accountsKey,
  exchange,
}: HighlightOauthExchangeInput<T>): HighlightOauthExchangeResult<T> {
  const client = useQueryClient();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [callback] = useState(() => readHighlightOauthCallback(searchParams));

  useEffect(() => {
    router.replace(path);
  }, [router, path]);

  const query = useQuery({
    queryKey: queryKey(callback.request?.state ?? ''),
    queryFn: async () => {
      const result = await exchange(callback.request ?? { code: '', state: '' });
      void client.invalidateQueries({ queryKey: accountsKey });
      return result;
    },
    enabled: callback.request !== null,
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  let state = callback.state;
  if (query.isSuccess) {
    state = HighlightOauthCallbackState.CONNECTED;
  } else if (query.isError) {
    state = HighlightOauthCallbackState.FAILED;
  }
  return { state, data: query.data ?? null, error: query.isError ? query.error : null };
}
