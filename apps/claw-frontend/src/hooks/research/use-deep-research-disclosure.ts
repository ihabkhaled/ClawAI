import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';

import { deepResearchRepository } from '@/repositories/research/deep-research.repository';
import type {
  DeepResearchDisclosureCheck,
  DeepResearchDisclosureText,
  UseDeepResearchDisclosureReturn,
} from '@/types/deep-research-disclosure.types';
import type {
  StartDeepResearchRequest,
  UseDeepResearchDisclosureParams,
} from '@/types/deep-research.types';

const textOf = (request: StartDeepResearchRequest): DeepResearchDisclosureText => ({
  topic: request.topic,
  questions: request.questions ?? [],
  focus: request.focus ?? null,
});

/**
 * The step in front of a start: the server looks for sensitive details (locally, nothing leaves), and a flagged
 * question goes on only after the person decides. The decision is bound to that exact text by its revision.
 */
export function useDeepResearchDisclosure({
  enabled,
  onCleared,
  onRedacted,
  onFailed,
}: UseDeepResearchDisclosureParams): {
  disclosure: UseDeepResearchDisclosureReturn;
  isChecking: boolean;
  gate: (request: StartDeepResearchRequest) => void;
} {
  const [pending, setPending] = useState<{
    request: StartDeepResearchRequest;
    check: DeepResearchDisclosureCheck;
  } | null>(null);
  const checking = useMutation({
    mutationFn: (request: StartDeepResearchRequest) =>
      deepResearchRepository.checkDisclosure(textOf(request)),
    onSuccess: (check, request) => {
      if (check.findings.length === 0) {
        onCleared(request);
        return;
      }
      setPending({ request, check });
    },
    onError: onFailed,
  });
  return {
    isChecking: checking.isPending,
    gate: (request) => {
      if (enabled) {
        checking.mutate(request);
        return;
      }
      onCleared(request);
    },
    disclosure: {
      check: pending?.check ?? null,
      authorize: (locale) => {
        if (pending === null || !pending.check.sendAsWrittenAllowed) {
          return;
        }
        setPending(null);
        onCleared({
          ...pending.request,
          disclosureConsent: { revision: pending.check.revision, locale },
        });
      },
      remove: () => {
        if (pending === null) {
          return;
        }
        setPending(null);
        onRedacted(pending.check.redacted);
      },
      close: () => setPending(null),
    },
  };
}
