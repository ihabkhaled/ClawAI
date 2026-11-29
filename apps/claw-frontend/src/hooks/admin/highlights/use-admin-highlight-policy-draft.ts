import type { HighlightAdminPolicyView } from '@claw/shared-types';
import { useState } from 'react';

import type {
  HighlightPolicyDraft,
  HighlightPolicyDraftChange,
} from '@/types/highlight-admin.types';

/**
 * The edit over one policy version. When another version arrives (saved, rolled back, or changed by
 * someone else) the edit is dropped, so a save never mixes two versions.
 */
export function useAdminHighlightPolicyDraft(view: HighlightAdminPolicyView | null): {
  draft: HighlightPolicyDraft | null;
  isDirty: boolean;
  change: (apply: HighlightPolicyDraftChange) => void;
  reset: () => void;
} {
  const [edit, setEdit] = useState<{ version: number; draft: HighlightPolicyDraft } | null>(null);
  const isDirty = edit !== null && edit.version === view?.version;
  const clean = view === null ? null : { config: view.config, texts: {} };
  const draft = isDirty ? edit.draft : clean;

  return {
    draft,
    isDirty,
    change: (apply) => {
      if (view !== null && draft !== null) {
        setEdit({ version: view.version, draft: apply(draft) });
      }
    },
    reset: () => setEdit(null),
  };
}
