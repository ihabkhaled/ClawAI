import {
  HighlightSourceKind,
  HighlightUploadStatus,
  type HighlightRetryDraftResponse,
} from '@claw/shared-types';
import { useEffect, useRef, useState } from 'react';

import { HighlightRetrySourceNote, HighlightSourceTab } from '@/enums/highlight.enum';
import type { HighlightRetryApplied, HighlightRetryInput } from '@/types/highlight.types';
import { highlightFormFromRetryDraft } from '@/utilities/highlight-retry.utility';
import { createHighlightForm } from '@/utilities/highlight-wizard.utility';

/** Fills the wizard from the draft, once, and brings back its video. */
export function useHighlightRetryApply(
  draft: HighlightRetryDraftResponse | undefined,
  input: HighlightRetryInput,
): HighlightRetryApplied {
  const { config, locale, patch, source } = input;
  const done = useRef(false);
  const [applied, setApplied] = useState<HighlightRetryApplied>({
    isApplied: false,
    sourceNote: null,
  });

  useEffect(() => {
    if (done.current || draft === undefined || config === null) {
      return;
    }
    done.current = true;
    patch(highlightFormFromRetryDraft(draft, createHighlightForm(config, locale)));
    let sourceNote: HighlightRetrySourceNote | null = null;
    if (draft.sourceKind !== HighlightSourceKind.UPLOAD) {
      // The same path as typing the address and pressing Check.
      if (draft.link !== null) {
        source.pickVideo(draft.link);
      }
    } else if (draft.upload?.status === HighlightUploadStatus.READY && draft.upload.source) {
      source.adoptUpload(draft.upload);
      sourceNote = HighlightRetrySourceNote.KEPT_UPLOAD;
    } else {
      source.setTab(HighlightSourceTab.FILE);
      sourceNote = HighlightRetrySourceNote.FILE_GONE;
    }
    setApplied({ isApplied: true, sourceNote });
  }, [draft, config, locale, patch, source]);

  return applied;
}
