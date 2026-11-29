import type { HighlightConfigResponse } from '@claw/shared-types';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { HIGHLIGHT_EMPTY_FORM } from '@/constants/highlight-wizard.constants';
import { useAuthStore } from '@/stores/auth.store';
import type { HighlightFormPatch, HighlightWizardForm } from '@/types/highlight.types';
import { loadHighlightDraft, saveHighlightDraft } from '@/utilities/highlight-draft.utility';
import { createHighlightForm } from '@/utilities/highlight-wizard.utility';

/** The wizard's values: the plan's defaults, then this user's saved draft, then what is typed. */
export function useHighlightWizardForm(
  config: HighlightConfigResponse | null,
  locale: string,
): { form: HighlightWizardForm; patch: HighlightFormPatch; userId: string } {
  const userId = useAuthStore((state) => state.user?.id ?? '');
  const [edited, setEdited] = useState<HighlightWizardForm | null>(null);
  const initial = useMemo(
    () =>
      config === null
        ? HIGHLIGHT_EMPTY_FORM
        : loadHighlightDraft(userId, createHighlightForm(config, locale)),
    [config, locale, userId],
  );

  useEffect(() => {
    if (edited !== null) {
      saveHighlightDraft(userId, edited);
    }
  }, [edited, userId]);

  const patch = useCallback<HighlightFormPatch>(
    (change) => setEdited((current) => ({ ...(current ?? initial), ...change })),
    [initial],
  );

  return { form: edited ?? initial, patch, userId };
}
