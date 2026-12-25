import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';

import { HIGHLIGHT_UPLOAD_INSTEAD_CODES } from '@/constants/highlight-upload.constants';
import { HIGHLIGHT_URL_LIMIT_CHARS } from '@/constants/highlight.constants';
import { HighlightSourceTab, HighlightUploadPhase } from '@/enums/highlight.enum';
import { useHighlightUpload } from '@/hooks/highlights/use-highlight-upload';
import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import { useHighlightUploadStore } from '@/stores/highlight-upload.store';
import type { TranslateFunction } from '@/types';
import type {
  HighlightFormPatch,
  HighlightSourceStepInput,
  UseHighlightSourceStepResult,
} from '@/types/highlight.types';
import {
  highlightErrorCodeOf,
  highlightRequestErrorMessage,
} from '@/utilities/highlight-format.utility';

/**
 * The video of a new job: a link to check, or a file to upload (ADR-254). Each way keeps its own
 * answer and only the chosen tab's answer counts. The link answer holds for the address it was asked
 * about. When the video site blocks our server (or is too slow), the upload tab is offered instead.
 */
export function useHighlightSourceStep(
  url: string,
  patch: HighlightFormPatch,
  t: TranslateFunction,
  limits: HighlightSourceStepInput = {},
): UseHighlightSourceStepResult {
  const [checkedUrl, setCheckedUrl] = useState('');
  // Until the user picks a tab, an upload that exists (started on another visit) opens the file tab.
  const [pickedTab, setTab] = useState<HighlightSourceTab | null>(null);
  const hasUpload = useHighlightUploadStore((state) => state.phase !== HighlightUploadPhase.IDLE);
  // Once shown, the file tab stays: clearing the upload must not jump back to the link tab.
  if (hasUpload && pickedTab === null) {
    setTab(HighlightSourceTab.FILE);
  }
  const tab = pickedTab ?? HighlightSourceTab.LINK;
  const fileSourceAvailable = limits.fileSourceEnabled !== false;
  const upload = useHighlightUpload({
    configuredMaxBytes: limits.maxUploadBytes ?? null,
    configuredMaxSeconds: limits.maxSourceSeconds ?? null,
    configuredMaxHeight: limits.maxSourceHeight ?? null,
    configuredMaxPixels: limits.maxSourcePixels ?? null,
    t,
  });
  const probe = useMutation({
    mutationFn: (target: string) => highlightRepository.probeSource({ url: target }),
  });
  const trimmed = url.trim();
  const isCurrent = checkedUrl === trimmed && trimmed !== '';
  const canCheck = trimmed !== '' && trimmed.length <= HIGHLIGHT_URL_LIMIT_CHARS;
  const isFile = tab === HighlightSourceTab.FILE && fileSourceAvailable;
  const failedCode = isCurrent && probe.isError ? highlightErrorCodeOf(probe.error) : null;

  const linkProbe = isCurrent ? (probe.data ?? null) : null;
  const linkError =
    isCurrent && probe.isError
      ? highlightRequestErrorMessage(
          probe.error,
          t,
          // No code means no answer came back: nothing is known about the link.
          failedCode === null
            ? 'highlights.errors.checkNotFinished'
            : 'highlights.errors.sourceUnreadable',
        )
      : null;

  return {
    probe: isFile ? upload.probe : linkProbe,
    isChecking: !isFile && probe.isPending,
    error: isFile ? null : linkError,
    canCheck,
    setUrl: (value) => patch({ url: value }),
    check: () => {
      if (canCheck && !probe.isPending) {
        setCheckedUrl(trimmed);
        probe.mutate(trimmed);
      }
    },
    tab: isFile ? HighlightSourceTab.FILE : HighlightSourceTab.LINK,
    setTab,
    fileSourceAvailable,
    upload,
    canUploadInstead:
      fileSourceAvailable && failedCode !== null && HIGHLIGHT_UPLOAD_INSTEAD_CODES.has(failedCode),
    uploadInstead: () => setTab(HighlightSourceTab.FILE),
    pickVideo: (watchUrl) => {
      // The same path as typing the address and pressing Check: nothing else about the link changes.
      patch({ url: watchUrl });
      setTab(HighlightSourceTab.LINK);
      setCheckedUrl(watchUrl);
      probe.mutate(watchUrl);
    },
    adoptUpload: (view) => {
      setTab(HighlightSourceTab.FILE);
      upload.adopt(view);
    },
  };
}
