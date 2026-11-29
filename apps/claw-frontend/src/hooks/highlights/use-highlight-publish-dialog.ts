import type { HighlightRenditionAspect } from '@claw/shared-types';
import { useState } from 'react';

import { HIGHLIGHT_EMPTY_FORM } from '@/constants/highlight-wizard.constants';
import { useHighlightPublishSubmit } from '@/hooks/highlights/use-highlight-publish-submit';
import { useYoutubeAccounts } from '@/hooks/highlights/use-youtube-accounts';
import { useTranslation } from '@/lib/i18n';
import type {
  HighlightPublishDialogInput,
  HighlightPublishForm,
  UseHighlightPublishDialogResult,
} from '@/types/highlight.types';
import {
  buildHighlightPublicationRequest,
  publishableHighlightAspects,
} from '@/utilities/highlight-publication.utility';
import { highlightPublishBlocker } from '@/utilities/highlight-wizard.utility';
import { activeHighlightAccounts } from '@/utilities/highlight-youtube.utility';

/** The upload form. Visibility starts PRIVATE and no declaration has a default answer. */
export function useHighlightPublishDialog(
  input: HighlightPublishDialogInput,
): UseHighlightPublishDialogResult {
  const { t } = useTranslation();
  const youtube = useYoutubeAccounts();
  const submitter = useHighlightPublishSubmit(input, t);
  const [form, setForm] = useState<HighlightPublishForm>(HIGHLIGHT_EMPTY_FORM.publish);
  const [chosenAspect, setAspect] = useState<HighlightRenditionAspect | null>(null);
  const [rightsAccepted, setRightsAccepted] = useState(false);
  const active = activeHighlightAccounts(youtube.accounts);
  const accountId = form.accountId === '' ? (active[0]?.id ?? '') : form.accountId;
  const aspects = publishableHighlightAspects(input.clips, input.target.clipId);
  const aspect = chosenAspect ?? aspects[0] ?? null;
  const needsRights = !input.job.rightsAttested;
  const blocker = highlightPublishBlocker({
    availability: input.job.youtubeUpload,
    accountId,
    rightsAccepted: !needsRights || rightsAccepted,
    declarations: [form.madeForKids, form.paidPromotion, form.syntheticMedia],
  });

  return {
    t,
    youtube: { ...youtube, accounts: active },
    form: { ...form, accountId },
    patch: (change) => setForm((current) => ({ ...current, ...change })),
    aspect,
    aspects,
    setAspect,
    needsRights,
    rightsAccepted,
    setRightsAccepted,
    blocker,
    isSubmitting: submitter.isSubmitting,
    error: submitter.error,
    submit: () => {
      const request = buildHighlightPublicationRequest({ ...form, accountId }, aspect);
      if (blocker === null && request !== null) {
        submitter.send(request);
      }
    },
  };
}
