import { HighlightTiktokPostStatus, HighlightTiktokPrivacy } from '@claw/shared-types';

import { HighlightTiktokFailReason } from '@/enums/highlight-tiktok-fail-reason.enum';
import { HighlightScheduleProblem } from '@/enums/highlight.enum';
import type { HighlightTiktokForm } from '@/types/highlight-tiktok.types';

/** Where TikTok sends the browser after sign-in; registered as-is in TikTok's Login Kit. */
export const HIGHLIGHT_TIKTOK_CALLBACK_PATH = '/highlights/tiktok/callback';

/** The only origin the consent redirect may go to. */
export const HIGHLIGHT_TIKTOK_AUTH_ORIGIN = 'https://www.tiktok.com';

/** `/highlights?panel=tiktok` scrolls to the connection card. */
export const HIGHLIGHTS_TIKTOK_PANEL = 'tiktok';
export const HIGHLIGHTS_TIKTOK_PANEL_ID = 'highlights-tiktok';

/** The links TikTok's content sharing guidelines require beside the consent. */
export const HIGHLIGHT_TIKTOK_MUSIC_USAGE_URL =
  'https://www.tiktok.com/legal/page/global/music-usage-confirmation/en';
export const HIGHLIGHT_TIKTOK_BRANDED_POLICY_URL =
  'https://www.tiktok.com/legal/page/global/bc-policy/en';
export const HIGHLIGHT_TIKTOK_TERMS_URL =
  'https://www.tiktok.com/legal/page/row/terms-of-service/en';
export const HIGHLIGHT_TIKTOK_PRIVACY_URL =
  'https://www.tiktok.com/legal/page/row/privacy-policy/en';

/** The order the privacy choices are listed in. No entry is a default. */
export const HIGHLIGHT_TIKTOK_PRIVACY_ORDER: readonly HighlightTiktokPrivacy[] = [
  HighlightTiktokPrivacy.PUBLIC_TO_EVERYONE,
  HighlightTiktokPrivacy.MUTUAL_FOLLOW_FRIENDS,
  HighlightTiktokPrivacy.FOLLOWER_OF_CREATOR,
  HighlightTiktokPrivacy.SELF_ONLY,
];

/** The consent sentence's `{music}` and `{policy}` holes. */
export const HIGHLIGHT_TIKTOK_CONSENT_LINKS: ReadonlyMap<
  string,
  { href: string; labelKey: string }
> = new Map([
  ['music', { href: HIGHLIGHT_TIKTOK_MUSIC_USAGE_URL, labelKey: 'highlights.tiktok.musicLink' }],
  [
    'policy',
    { href: HIGHLIGHT_TIKTOK_BRANDED_POLICY_URL, labelKey: 'highlights.tiktok.brandedPolicyLink' },
  ],
]);

/** Comment, duet and stitch: each off until ticked, greyed out when the account has it off. */
export const HIGHLIGHT_TIKTOK_INTERACTIONS = [
  {
    key: 'allowComment',
    disabledBy: 'commentDisabled',
    labelKey: 'highlights.tiktok.allowComment',
  },
  { key: 'allowDuet', disabledBy: 'duetDisabled', labelKey: 'highlights.tiktok.allowDuet' },
  { key: 'allowStitch', disabledBy: 'stitchDisabled', labelKey: 'highlights.tiktok.allowStitch' },
] as const;

/** Still changing without the user doing anything. */
export const HIGHLIGHT_TIKTOK_PENDING_POST_STATUSES: ReadonlySet<HighlightTiktokPostStatus> =
  new Set([
    HighlightTiktokPostStatus.QUEUED,
    HighlightTiktokPostStatus.POSTING,
    HighlightTiktokPostStatus.PROCESSING,
  ]);

/** Not yet handed to TikTok: the server still allows a cancel. */
export const HIGHLIGHT_TIKTOK_CANCELLABLE_POST_STATUSES: ReadonlySet<HighlightTiktokPostStatus> =
  new Set([HighlightTiktokPostStatus.QUEUED, HighlightTiktokPostStatus.POSTING]);

/** A clip in one of these may be posted again to the same account. */
export const HIGHLIGHT_TIKTOK_REPOSTABLE_STATUSES: ReadonlySet<HighlightTiktokPostStatus> = new Set(
  [HighlightTiktokPostStatus.FAILED, HighlightTiktokPostStatus.CANCELLED],
);

/**
 * The words TikTok sends as the reason of a refused or failed post, and the sentence key each one is
 * shown with (`highlights.tiktok.failReasons.<key>`). A word not listed is shown as TikTok sent it.
 */
export const HIGHLIGHT_TIKTOK_FAIL_REASON_KEYS: ReadonlyMap<string, HighlightTiktokFailReason> =
  new Map([
    ['unaudited_client_can_only_post_to_private_accounts', HighlightTiktokFailReason.UNAUDITED],
    ['url_ownership_unverified', HighlightTiktokFailReason.DOMAIN_NOT_VERIFIED],
    ['video_pull_failed', HighlightTiktokFailReason.VIDEO_PULL_FAILED],
    ['privacy_level_option_mismatch', HighlightTiktokFailReason.PRIVACY_MISMATCH],
    ['spam_risk_too_many_posts', HighlightTiktokFailReason.TOO_MANY_POSTS],
    ['spam_risk_user_banned_from_posting', HighlightTiktokFailReason.BANNED],
    ['reached_active_user_cap', HighlightTiktokFailReason.USER_CAP],
    ['rate_limit_exceeded', HighlightTiktokFailReason.RATE_LIMIT],
    ['file_format_check_failed', HighlightTiktokFailReason.VIDEO_REJECTED],
    ['duration_check_failed', HighlightTiktokFailReason.VIDEO_REJECTED],
    ['frame_rate_check_failed', HighlightTiktokFailReason.VIDEO_REJECTED],
    ['auth_removed', HighlightTiktokFailReason.RECONNECT],
    ['scope_not_authorized', HighlightTiktokFailReason.RECONNECT],
    ['access_token_invalid', HighlightTiktokFailReason.RECONNECT],
    ['token_not_authorized_for_specified_user', HighlightTiktokFailReason.RECONNECT],
    ['publish_cancelled', HighlightTiktokFailReason.CANCELLED_AT_TIKTOK],
    ['internal', HighlightTiktokFailReason.TIKTOK_SIDE],
  ]);

/** A `datetime-local` time is cut to the minute, so "now" may read up to this far in the past. */
// invariant(unit): one minute in milliseconds, the precision of the time input
export const HIGHLIGHT_TIKTOK_PAST_TOLERANCE_MS = 60_000;

/** Why the TikTok schedule is refused; `{minutes}` and `{hours}` are filled from the limits. */
export const HIGHLIGHT_TIKTOK_SCHEDULE_PROBLEM_KEYS: Readonly<
  Record<HighlightScheduleProblem, string>
> = {
  [HighlightScheduleProblem.NO_START]: 'highlights.schedule.problems.noStart',
  [HighlightScheduleProblem.GAP_INVALID]: 'highlights.schedule.problems.gapInvalid',
  [HighlightScheduleProblem.GAP_TOO_LARGE]: 'highlights.tiktok.problems.gapTooLarge',
  [HighlightScheduleProblem.GAP_TOO_SMALL]: 'highlights.errors.scheduleGapTooSmall',
  [HighlightScheduleProblem.NO_TIME]: 'highlights.schedule.problems.noTime',
  [HighlightScheduleProblem.IN_PAST]: 'highlights.errors.scheduleInPast',
  [HighlightScheduleProblem.TOO_FAR]: 'highlights.tiktok.problems.tooFar',
  [HighlightScheduleProblem.FIRST_TOO_LATE]: 'highlights.tiktok.problems.firstTooLate',
};

/** Nothing is chosen for the user: no privacy, every switch off (TikTok's content sharing rules). */
export const HIGHLIGHT_TIKTOK_EMPTY_FORM: HighlightTiktokForm = {
  privacy: null,
  interactions: { allowComment: false, allowDuet: false, allowStitch: false },
  disclosure: { isOn: false, yourBrand: false, brandedContent: false },
};
