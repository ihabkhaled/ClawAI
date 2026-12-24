import type {
  HighlightClipView,
  HighlightCreateTiktokPostsRequest,
  HighlightRenditionAspect,
  HighlightTiktokCreatorInfoResponse,
  HighlightTiktokPostView,
  HighlightTiktokPrivacy,
  HighlightYoutubeAvailability,
  HighlightTiktokAccountView,
} from '@claw/shared-types';

import type {
  HighlightOauthCallbackState,
  HighlightPublishTiming,
  HighlightScheduleProblem,
  HighlightTiktokBlocker,
} from '@/enums/highlight.enum';
import type { TranslateFunction } from '@/types';
import type {
  HighlightScheduleRequest,
  HighlightScheduleSlot,
} from '@/types/highlight-schedule.types';
import type { HighlightPublishDialogInput, HighlightPublishTarget } from '@/types/highlight.types';

export type UseTiktokAccountsResult = {
  availability: HighlightYoutubeAvailability | null;
  accounts: HighlightTiktokAccountView[];
  isLoading: boolean;
  isError: boolean;
  retry: () => void;
};

export type UseTiktokConnectionResult = UseTiktokAccountsResult & {
  t: TranslateFunction;
  cardRef: (node: HTMLElement | null) => void;
  isAdmin: boolean;
  canConnect: boolean;
  /** False when new work is not allowed: the card only manages accounts already connected. */
  isNewWorkAllowed: boolean;
  isConnecting: boolean;
  connect: () => void;
  disconnectId: string | null;
  isDisconnecting: boolean;
  askDisconnect: (accountId: string) => void;
  dismissDisconnect: () => void;
  confirmDisconnect: () => void;
};

export type UseTiktokCallbackResult = {
  t: TranslateFunction;
  state: HighlightOauthCallbackState;
  nickname: string;
  errorMessage: string;
};

/** What the schedule plan reads besides the draft. */
export type HighlightTiktokScheduleLimits = {
  maxGapMinutes: number;
  maxHoldHours: number;
  dailyPostLimit: number;
  /** Posts sent in the last 24 hours plus the ones still waiting for this account. */
  usedToday: number;
  latestPendingAt: string | null;
};

export type HighlightTiktokScheduleSlot = HighlightScheduleSlot & {
  /** Where the daily limit moves it to (about), or null when it stays. */
  rolledAt: number | null;
};

export type HighlightTiktokSchedulePlan = {
  slots: HighlightTiktokScheduleSlot[];
  problem: HighlightScheduleProblem | null;
  /** Null while there is a problem. */
  request: HighlightScheduleRequest | null;
};

export type UseHighlightTiktokScheduleResult = {
  timing: HighlightPublishTiming;
  isScheduled: boolean;
  start: string;
  gap: string;
  timeZone: string;
  slots: HighlightTiktokScheduleSlot[];
  problem: HighlightScheduleProblem | null;
  setTiming: (timing: HighlightPublishTiming) => void;
  setStart: (start: string) => void;
  setGap: (gap: string) => void;
  setTime: (clipId: string, value: string) => void;
  /** Checks again against the clock and returns what to send, or null when refused. */
  confirm: () => HighlightScheduleRequest | null;
};

export type HighlightTiktokPrivacyChoice = {
  value: HighlightTiktokPrivacy;
  isDisabled: boolean;
};

/** One clip of the post form. */
export type HighlightTiktokClipRow = {
  clip: HighlightClipView;
  /** The caption as typed. */
  title: string;
  /** Longer than this account can post: shown, never sent. */
  isTooLong: boolean;
};

/** The three switches TikTok lets a post allow. */
export type HighlightTiktokInteractions = {
  allowComment: boolean;
  allowDuet: boolean;
  allowStitch: boolean;
};

export type HighlightTiktokDisclosure = {
  isOn: boolean;
  yourBrand: boolean;
  brandedContent: boolean;
};

export type HighlightTiktokForm = {
  privacy: HighlightTiktokPrivacy | null;
  interactions: HighlightTiktokInteractions;
  disclosure: HighlightTiktokDisclosure;
};

export type HighlightTiktokBlockerInput = {
  accountId: string;
  clipCount: number;
  privacy: HighlightTiktokPrivacy | null;
  disclosure: HighlightTiktokDisclosure;
  rightsAccepted: boolean;
  consentAccepted: boolean;
};

export type HighlightTiktokRequestInput = {
  accountId: string;
  aspect: HighlightRenditionAspect;
  rows: readonly HighlightTiktokClipRow[];
  schedule: HighlightScheduleRequest;
  form: HighlightTiktokForm;
  creator: HighlightTiktokCreatorInfoResponse;
};

export type UseHighlightTiktokEntryResult = {
  canPost: boolean;
  /** A YouTube-link job whose channel is not connected: say why the button is missing. */
  needsOwnChannel: boolean;
  target: HighlightPublishTarget | null;
  open: (target: HighlightPublishTarget) => void;
  close: () => void;
};

export type HighlightTiktokDialogInput = HighlightPublishDialogInput;

export type UseHighlightTiktokSubmitResult = {
  send: (request: HighlightCreateTiktokPostsRequest) => void;
  isSubmitting: boolean;
  error: string | null;
};

export type UseHighlightTiktokDialogResult = {
  t: TranslateFunction;
  accounts: HighlightTiktokAccountView[];
  isLoadingAccounts: boolean;
  accountId: string;
  setAccountId: (accountId: string) => void;
  creator: HighlightTiktokCreatorInfoResponse | null;
  isLoadingCreator: boolean;
  creatorError: string | null;
  retryCreator: () => void;
  aspect: HighlightRenditionAspect | null;
  aspects: HighlightRenditionAspect[];
  setAspect: (aspect: HighlightRenditionAspect) => void;
  rows: HighlightTiktokClipRow[];
  setTitle: (clipId: string, title: string) => void;
  privacyChoices: HighlightTiktokPrivacyChoice[];
  form: HighlightTiktokForm;
  setPrivacy: (privacy: HighlightTiktokPrivacy) => void;
  setInteraction: (key: keyof HighlightTiktokInteractions, on: boolean) => void;
  setDisclosure: (change: Partial<HighlightTiktokDisclosure>) => void;
  schedule: UseHighlightTiktokScheduleResult;
  needsRights: boolean;
  rightsAccepted: boolean;
  setRightsAccepted: (accepted: boolean) => void;
  consentAccepted: boolean;
  setConsentAccepted: (accepted: boolean) => void;
  blocker: HighlightTiktokBlocker | null;
  canSubmit: boolean;
  isSubmitting: boolean;
  error: string | null;
  submit: () => void;
};

export type UseHighlightTiktokPreviewResult = {
  t: TranslateFunction;
  posterRef: (node: HTMLElement | null) => void;
  posterUrl: string | null;
  videoUrl: string | null;
  captionsUrl: string | null;
  isPlaying: boolean;
  hasError: boolean;
  play: () => void;
  onMediaError: () => void;
};

export type UseHighlightTiktokPostsResult = {
  t: TranslateFunction;
  locale: string;
  posts: HighlightTiktokPostView[];
  isError: boolean;
  retry: () => void;
};

export type UseHighlightTiktokPostRowResult = {
  t: TranslateFunction;
  isBusy: boolean;
  canCancel: boolean;
  cancel: () => void;
};

export type HighlightTiktokDialogProps = HighlightTiktokDialogInput;

export type HighlightTiktokSectionProps = { dialog: UseHighlightTiktokDialogResult };

export type HighlightTiktokClipPreviewProps = {
  clip: HighlightClipView;
  aspect: HighlightRenditionAspect;
  /** One clip: the video is shown at once. */
  startPlaying: boolean;
};

export type HighlightTiktokPostsProps = {
  jobId: string;
  clips: HighlightClipView[];
};

export type HighlightTiktokPostRowProps = {
  post: HighlightTiktokPostView;
  clipTitle: string;
  locale: string;
};

export type HighlightTiktokConsentProps = {
  id: string;
  branded: boolean;
  checked: boolean;
  onChange: (checked: boolean) => void;
  t: TranslateFunction;
};

/** A translated sentence cut at its `{name}` holes, for links inside it. */
export type HighlightTextPart = { text: string; name: string | null };
