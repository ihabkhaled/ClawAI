import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';

import { HIGHLIGHT_URL_LIMIT_CHARS } from '@/constants/highlight.constants';
import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import type { TranslateFunction } from '@/types';
import type { HighlightFormPatch, UseHighlightSourceStepResult } from '@/types/highlight.types';
import { highlightRequestErrorMessage } from '@/utilities/highlight-format.utility';

/** Check the link. The answer counts only for the address it was asked about. */
export function useHighlightSourceStep(
  url: string,
  patch: HighlightFormPatch,
  t: TranslateFunction,
): UseHighlightSourceStepResult {
  const [checkedUrl, setCheckedUrl] = useState('');
  const probe = useMutation({
    mutationFn: (target: string) => highlightRepository.probeSource({ url: target }),
  });
  const trimmed = url.trim();
  const isCurrent = checkedUrl === trimmed && trimmed !== '';
  const canCheck = trimmed !== '' && trimmed.length <= HIGHLIGHT_URL_LIMIT_CHARS;

  return {
    probe: isCurrent ? (probe.data ?? null) : null,
    isChecking: probe.isPending,
    error:
      isCurrent && probe.isError
        ? highlightRequestErrorMessage(probe.error, t, 'highlights.errors.sourceUnreadable')
        : null,
    canCheck,
    setUrl: (value) => patch({ url: value }),
    check: () => {
      if (canCheck && !probe.isPending) {
        setCheckedUrl(trimmed);
        probe.mutate(trimmed);
      }
    },
  };
}
