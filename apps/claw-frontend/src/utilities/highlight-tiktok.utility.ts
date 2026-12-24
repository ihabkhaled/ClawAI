import {
  HIGHLIGHT_TIKTOK_CONSENT_VERSION,
  HighlightRenditionAspect,
  HighlightTiktokPostStatus,
  HighlightTiktokPrivacy,
  HighlightYoutubeAccountStatus,
} from '@claw/shared-types';
import type {
  HighlightClipView,
  HighlightCreateTiktokPostsRequest,
  HighlightTiktokAccountView,
  HighlightTiktokCreatorInfoResponse,
  HighlightTiktokPostView,
} from '@claw/shared-types';

import {
  HIGHLIGHT_TIKTOK_AUTH_ORIGIN,
  HIGHLIGHT_TIKTOK_FAIL_REASON_KEYS,
  HIGHLIGHT_TIKTOK_PRIVACY_ORDER,
  HIGHLIGHT_TIKTOK_REPOSTABLE_STATUSES,
} from '@/constants/highlight-tiktok.constants';
import { HighlightTiktokBlocker } from '@/enums/highlight.enum';
import type {
  HighlightTextPart,
  HighlightTiktokBlockerInput,
  HighlightTiktokDisclosure,
  HighlightTiktokPrivacyChoice,
  HighlightTiktokRequestInput,
} from '@/types/highlight-tiktok.types';
import { readyHighlightRenditions } from '@/utilities/highlight-clip.utility';

/** The consent redirect is followed only when it goes to TikTok's own sign-in origin. */
export function isTiktokAuthorizationUrl(url: string): boolean {
  try {
    return new URL(url).origin === HIGHLIGHT_TIKTOK_AUTH_ORIGIN;
  } catch {
    return false;
  }
}

export function activeTiktokAccounts(
  accounts: readonly HighlightTiktokAccountView[],
): HighlightTiktokAccountView[] {
  return accounts.filter((account) => account.status === HighlightYoutubeAccountStatus.ACTIVE);
}

/** Vertical first: it is what TikTok shows full screen. */
export function preferredTiktokAspect(
  aspects: readonly HighlightRenditionAspect[],
): HighlightRenditionAspect | null {
  return aspects.includes(HighlightRenditionAspect.PORTRAIT)
    ? HighlightRenditionAspect.PORTRAIT
    : (aspects[0] ?? null);
}

/**
 * The clips the form offers, by rank: the one asked for, or every clip with a finished file of the
 * shape that is not already waiting or posted on this account.
 */
export function highlightTiktokClips(
  clips: readonly HighlightClipView[],
  clipId: string | null,
  aspect: HighlightRenditionAspect | null,
  accountId: string,
  posts: readonly HighlightTiktokPostView[],
): HighlightClipView[] {
  const chosen = clips.filter((clip) => {
    const ready = readyHighlightRenditions(clip).some((item) => item.aspect === aspect);
    if (clipId !== null) {
      return clip.id === clipId && ready;
    }
    return (
      ready &&
      !posts.some(
        (post) =>
          post.clipId === clip.id &&
          post.accountId === accountId &&
          post.aspect === aspect &&
          !HIGHLIGHT_TIKTOK_REPOSTABLE_STATUSES.has(post.status),
      )
    );
  });
  return chosen.toSorted((first, second) => first.rank - second.rank);
}

export function isHighlightClipTooLongForTiktok(
  clip: HighlightClipView,
  maxSeconds: number,
): boolean {
  return Math.ceil((clip.endMs - clip.startMs) / 1000) > maxSeconds;
}

/** Posts of one account that still wait for TikTok: they use the daily room too. */
export function waitingTiktokPostCount(
  posts: readonly HighlightTiktokPostView[],
  accountId: string,
): number {
  return posts.filter(
    (post) =>
      post.accountId === accountId &&
      (post.status === HighlightTiktokPostStatus.QUEUED ||
        post.status === HighlightTiktokPostStatus.POSTING),
  ).length;
}

/**
 * The privacy choices TikTok offers this creator. An unreviewed app may only use "Only me", and
 * branded content may never be "Only me". There is no default.
 */
export function highlightTiktokPrivacyChoices(
  creator: HighlightTiktokCreatorInfoResponse | null,
  disclosure: HighlightTiktokDisclosure,
): HighlightTiktokPrivacyChoice[] {
  if (creator === null) {
    return [];
  }
  const branded = disclosure.isOn && disclosure.brandedContent;
  return HIGHLIGHT_TIKTOK_PRIVACY_ORDER.filter((value) =>
    creator.privacyOptions.includes(value),
  ).map((value) => {
    const isSelfOnly = value === HighlightTiktokPrivacy.SELF_ONLY;
    return {
      value,
      isDisabled: (creator.onlyPrivateAllowed && !isSelfOnly) || (branded && isSelfOnly),
    };
  });
}

/** How TikTok will label the post, or what is still missing from the disclosure. */
export function highlightTiktokDisclosureNoteKey(disclosure: HighlightTiktokDisclosure): string {
  if (disclosure.brandedContent) {
    return 'highlights.tiktok.labelPartnership';
  }
  return disclosure.yourBrand
    ? 'highlights.tiktok.labelPromotional'
    : 'highlights.tiktok.disclosureRequired';
}

/** The sentence for a reason TikTok gave, or null when it has none and the word is shown as sent. */
export function highlightTiktokFailReasonKey(reason: string | null): string | null {
  const key = reason === null ? undefined : HIGHLIGHT_TIKTOK_FAIL_REASON_KEYS.get(reason);
  return key === undefined ? null : `highlights.tiktok.failReasons.${key}`;
}

/** The first thing still missing, in the order of the form. */
export function highlightTiktokBlocker(
  input: HighlightTiktokBlockerInput,
): HighlightTiktokBlocker | null {
  const { disclosure } = input;
  const checks: Array<[boolean, HighlightTiktokBlocker]> = [
    [input.accountId === '', HighlightTiktokBlocker.NO_ACCOUNT],
    [input.clipCount === 0, HighlightTiktokBlocker.NO_CLIPS],
    [input.privacy === null, HighlightTiktokBlocker.NEEDS_PRIVACY],
    [
      disclosure.isOn && !disclosure.yourBrand && !disclosure.brandedContent,
      HighlightTiktokBlocker.NEEDS_DISCLOSURE,
    ],
    [!input.rightsAccepted, HighlightTiktokBlocker.NEEDS_RIGHTS],
    [!input.consentAccepted, HighlightTiktokBlocker.NEEDS_CONSENT],
  ];
  return checks.find(([isMissing]) => isMissing)?.[1] ?? null;
}

/** Null until the privacy is chosen. A switch the creator has off is never sent as on. */
export function buildHighlightTiktokRequest({
  accountId,
  aspect,
  rows,
  schedule,
  form,
  creator,
}: HighlightTiktokRequestInput): HighlightCreateTiktokPostsRequest | null {
  const { privacy, interactions, disclosure } = form;
  if (privacy === null) {
    return null;
  }
  const yourBrand = disclosure.isOn && disclosure.yourBrand;
  const brandedContent = disclosure.isOn && disclosure.brandedContent;
  return {
    accountId,
    aspect,
    clips: rows
      .filter((row) => !row.isTooLong)
      .map((row) => ({ clipId: row.clip.id, title: row.title })),
    schedule,
    privacyLevel: privacy,
    allowComment: interactions.allowComment && !creator.commentDisabled,
    allowDuet: interactions.allowDuet && !creator.duetDisabled,
    allowStitch: interactions.allowStitch && !creator.stitchDisabled,
    commercialDisclosure: yourBrand || brandedContent,
    yourBrand,
    brandedContent,
    consentVersion: HIGHLIGHT_TIKTOK_CONSENT_VERSION,
    consentAccepted: true,
  };
}

/** Cuts "a {link} b" into its parts, so a component can put a link in the hole. */
export function splitHighlightText(template: string): HighlightTextPart[] {
  return template
    .split(/(\{\w+\})/u)
    .filter((piece) => piece !== '')
    .map((piece) => {
      const hole = /^\{(\w+)\}$/u.exec(piece);
      return { text: piece, name: hole?.[1] ?? null };
    });
}
