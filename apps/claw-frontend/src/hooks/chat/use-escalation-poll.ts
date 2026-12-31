import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';

import {
  ESCALATION_POLL_INTERVAL_MS,
  ESCALATION_POLL_MESSAGES_LIMIT,
  MAX_ESCALATION_POLL_COUNT,
  ROUTES,
} from '@/constants';
import { useLabPollBudget } from '@/hooks/chat/use-lab-poll-budget';
import { chatRepository } from '@/repositories/chat/chat.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type {
  EscalationChainMetadata,
  EscalationChainSynthesisState,
  UseEscalationPollResult,
} from '@/types';

export function useEscalationPoll(threadId: string | null): UseEscalationPollResult {
  const router = useRouter();
  const [pollingEnabled, setPollingEnabled] = useState(false);
  const [isEscalationError, setIsEscalationError] = useState(false);
  const autoNavTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { spend: spendPoll, reset: resetPollBudget } = useLabPollBudget(
    MAX_ESCALATION_POLL_COUNT,
    ESCALATION_POLL_INTERVAL_MS,
  );

  useEffect(() => {
    resetPollBudget();
    setIsEscalationError(false);
    setPollingEnabled(!!threadId);
  }, [threadId, resetPollBudget]);

  const { data } = useQuery({
    queryKey: queryKeys.threads.messages(threadId ?? '', 1),
    queryFn: () => {
      if (spendPoll()) {
        setPollingEnabled(false);
      }
      return chatRepository.getMessagesPaginated(
        threadId ?? '',
        undefined,
        ESCALATION_POLL_MESSAGES_LIMIT,
      );
    },
    enabled: pollingEnabled,
    refetchInterval: pollingEnabled ? ESCALATION_POLL_INTERVAL_MS : false,
  });

  const synthesisMessage = (() => {
    const found = (data?.data ?? []).find((msg) => {
      const meta = msg.metadata as Record<string, unknown> | null;
      return meta?.['escalationChain'] === true;
    });
    if (!found) {
      return null;
    }
    const state: EscalationChainSynthesisState = {
      content: found.content,
      metadata: found.metadata as EscalationChainMetadata,
      message: found,
    };
    return state;
  })();

  const isSynthesisReady = synthesisMessage !== null;

  // Fast path: stop polling — and unblock the submit button — the moment
  // the backend writes an error-tagged ASSISTANT message, instead of
  // waiting out the full MAX_ESCALATION_POLL_COUNT backstop above. Matches
  // the pattern already used by best-of-n / cost-ensemble / decompose /
  // pipeline / repair / role-pack / verify.
  useEffect(() => {
    const messages = data?.data ?? [];
    const errorMsg = messages.find((msg) => {
      const meta = msg.metadata as Record<string, unknown> | null;
      return meta?.['error'] === true;
    });
    if (errorMsg) {
      setIsEscalationError(true);
      setPollingEnabled(false);
    }
  }, [data]);

  useEffect(() => {
    if (isSynthesisReady) {
      setPollingEnabled(false);
    }
  }, [isSynthesisReady, threadId, router]);

  const handleViewInThread = useCallback((): void => {
    if (autoNavTimerRef.current) {
      clearTimeout(autoNavTimerRef.current);
    }
    if (threadId) {
      router.push(ROUTES.CHAT_THREAD(threadId));
    }
  }, [threadId, router]);

  return {
    synthesisMessage,
    isPolling: pollingEnabled,
    isSynthesisReady,
    isEscalationError,
    handleViewInThread,
  };
}
