import { HighlightTiktokPrivacy } from '@claw/shared-types';
import type { HighlightRenditionAspect } from '@claw/shared-types';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { HIGHLIGHT_TIKTOK_EMPTY_FORM } from '@/constants/highlight-tiktok.constants';
import { useHighlightTiktokSchedule } from '@/hooks/highlights/use-highlight-tiktok-schedule';
import { useHighlightTiktokSubmit } from '@/hooks/highlights/use-highlight-tiktok-submit';
import { useTiktokAccounts } from '@/hooks/highlights/use-tiktok-accounts';
import { useTranslation } from '@/lib/i18n';
import { highlightTiktokRepository } from '@/repositories/highlights/highlight-tiktok.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type {
  HighlightTiktokDialogInput,
  HighlightTiktokForm,
  UseHighlightTiktokDialogResult,
} from '@/types/highlight-tiktok.types';
import { highlightRequestErrorMessage } from '@/utilities/highlight-format.utility';
import { publishableHighlightAspects } from '@/utilities/highlight-publication.utility';
import {
  activeTiktokAccounts,
  buildHighlightTiktokRequest,
  highlightTiktokBlocker,
  highlightTiktokClips,
  highlightTiktokPrivacyChoices,
  isHighlightClipTooLongForTiktok,
  preferredTiktokAspect,
  waitingTiktokPostCount,
} from '@/utilities/highlight-tiktok.utility';

/**
 * The "Post to TikTok" form (TikTok's content sharing guidelines): creator info is asked on open,
 * nothing is chosen for the user, and nothing is sent without their explicit consent.
 */
export function useHighlightTiktokDialog(
  input: HighlightTiktokDialogInput,
): UseHighlightTiktokDialogResult {
  const { t } = useTranslation();
  const linked = useTiktokAccounts();
  const submitter = useHighlightTiktokSubmit(input, t);
  const [chosenAccount, setAccountId] = useState('');
  const [chosenAspect, setAspect] = useState<HighlightRenditionAspect | null>(null);
  const [titles, setTitles] = useState<Readonly<Record<string, string>>>({});
  const [form, setForm] = useState<HighlightTiktokForm>(HIGHLIGHT_TIKTOK_EMPTY_FORM);
  const [rightsAccepted, setRightsAccepted] = useState(false);
  // The consent is for one account and one declaration: another one asks again.
  const [consentFor, setConsentFor] = useState<string | null>(null);

  const accounts = activeTiktokAccounts(linked.accounts);
  const accountId = chosenAccount === '' ? (accounts[0]?.id ?? '') : chosenAccount;
  const creatorQuery = useQuery({
    queryKey: queryKeys.highlights.tiktokCreator(accountId),
    queryFn: () => highlightTiktokRepository.getCreatorInfo(accountId),
    enabled: accountId !== '',
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  // Every post of the user: what already waits counts against the daily limit.
  const postsQuery = useQuery({
    queryKey: queryKeys.highlights.tiktokPosts(''),
    queryFn: () => highlightTiktokRepository.listPosts(null),
    staleTime: 0,
  });
  const posts = postsQuery.data?.items ?? [];
  const creator = creatorQuery.data ?? null;

  const aspects = publishableHighlightAspects(input.clips, input.target.clipId);
  const aspect = chosenAspect ?? preferredTiktokAspect(aspects);
  const rows = highlightTiktokClips(input.clips, input.target.clipId, aspect, accountId, posts).map(
    (clip) => ({
      clip,
      title: titles[clip.id] ?? clip.title,
      isTooLong:
        creator !== null && isHighlightClipTooLongForTiktok(clip, creator.maxVideoDurationSeconds),
    }),
  );
  const sendable = rows.filter((row) => !row.isTooLong);

  const limits = creator?.limits;
  const schedule = useHighlightTiktokSchedule(
    sendable.map((row) => ({ id: row.clip.id, title: row.clip.title })),
    {
      maxGapMinutes: limits?.maxGapMinutes ?? 1,
      maxHoldHours: limits?.maxHoldHours ?? 1,
      dailyPostLimit: limits?.dailyPostLimit ?? 1,
      usedToday: (limits?.postsInLast24Hours ?? 0) + waitingTiktokPostCount(posts, accountId),
      latestPendingAt: limits?.latestPendingAt ?? null,
    },
    limits?.defaultGapMinutes ?? 1,
  );

  const privacyChoices = highlightTiktokPrivacyChoices(creator, form.disclosure);
  // A choice TikTok no longer offers, or the form now forbids, counts as not chosen.
  const privacy =
    privacyChoices.find((choice) => choice.value === form.privacy && !choice.isDisabled)?.value ??
    null;
  const effective: HighlightTiktokForm = { ...form, privacy };
  const branded = form.disclosure.isOn && form.disclosure.brandedContent;
  const consentKey = `${accountId}:${String(branded)}`;
  const consentAccepted = consentFor === consentKey;
  const needsRights = !input.job.rightsAttested;
  const blocker = highlightTiktokBlocker({
    accountId,
    clipCount: sendable.length,
    privacy,
    disclosure: form.disclosure,
    rightsAccepted: !needsRights || rightsAccepted,
    consentAccepted,
  });
  const canSubmit =
    creator !== null &&
    !creatorQuery.isFetching &&
    blocker === null &&
    schedule.problem === null &&
    !submitter.isSubmitting;

  return {
    t,
    accounts,
    isLoadingAccounts: linked.isLoading,
    accountId,
    setAccountId,
    creator,
    isLoadingCreator: creatorQuery.isFetching,
    creatorError: creatorQuery.isError
      ? highlightRequestErrorMessage(creatorQuery.error, t, 'highlights.tiktok.creatorError')
      : null,
    retryCreator: () => void creatorQuery.refetch(),
    aspect,
    aspects,
    setAspect,
    rows,
    setTitle: (clipId, title) => setTitles((current) => ({ ...current, [clipId]: title })),
    privacyChoices,
    form: effective,
    setPrivacy: (next) => setForm((current) => ({ ...current, privacy: next })),
    setInteraction: (key, on) =>
      setForm((current) => ({ ...current, interactions: { ...current.interactions, [key]: on } })),
    setDisclosure: (change) =>
      setForm((current) => {
        const disclosure = { ...current.disclosure, ...change };
        const isBranded = disclosure.isOn && disclosure.brandedContent;
        // Branded content cannot be "Only me": the choice is made again, never changed for them.
        const keep = !(isBranded && current.privacy === HighlightTiktokPrivacy.SELF_ONLY);
        return { ...current, disclosure, privacy: keep ? current.privacy : null };
      }),
    schedule,
    needsRights,
    rightsAccepted,
    setRightsAccepted,
    consentAccepted,
    setConsentAccepted: (accepted) => setConsentFor(accepted ? consentKey : null),
    blocker,
    canSubmit,
    isSubmitting: submitter.isSubmitting,
    error: submitter.error,
    submit: () => {
      if (!canSubmit || aspect === null || creator === null) {
        return;
      }
      const times = schedule.confirm();
      if (times === null) {
        return;
      }
      const request = buildHighlightTiktokRequest({
        accountId,
        aspect,
        rows: sendable,
        schedule: times,
        form: effective,
        creator,
      });
      if (request !== null) {
        submitter.send(request);
      }
    },
  };
}
