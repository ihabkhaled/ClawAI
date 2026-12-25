import type {
  HighlightActivityData,
  HighlightAspect,
  HighlightCategory,
  HighlightClipFraming,
  HighlightClipView,
  HighlightConfigResponse,
  HighlightCreatePublicationRequest,
  HighlightEstimateResponse,
  HighlightJobDetail,
  HighlightJobSummary,
  HighlightLimitsView,
  HighlightMaybeView,
  HighlightModelRef,
  HighlightProbeResponse,
  HighlightRenditionAspect,
  HighlightUploadView,
  HighlightVisibility,
  HighlightYoutubeAccountView,
  HighlightYoutubeAvailability,
  HighlightYoutubeVideoView,
  Locale,
} from '@claw/shared-types';
import type { ReactNode } from 'react';

import type { FeaturePageView } from '@/enums/feature-access-status.enum';
import type {
  HighlightClipSort,
  HighlightDeclarationAnswer,
  HighlightOauthCallbackState,
  HighlightOwnVideoFilter,
  HighlightPublishBlocker,
  HighlightRetrySourceNote,
  HighlightSourceTab,
  HighlightWizardStep,
} from '@/enums/highlight.enum';
import type { HighlightsPageTab } from '@/enums/highlights-page-tab.enum';
import type { SseConnectionHealth } from '@/enums/sse-connection-health.enum';
import type { GroupedModels, ParallelModelRow, TranslateFunction } from '@/types';
import type { FeatureAccessView } from '@/types/feature-access.types';
import type { UseHighlightPublishScheduleResult } from '@/types/highlight-schedule.types';
import type { UseHighlightTiktokEntryResult } from '@/types/highlight-tiktok.types';
import type { UseHighlightUploadResult } from '@/types/highlight-upload.types';

export type HighlightPublishForm = {
  autoUpload: boolean;
  visibility: HighlightVisibility;
  accountId: string;
  madeForKids: HighlightDeclarationAnswer | null;
  paidPromotion: HighlightDeclarationAnswer | null;
  syntheticMedia: HighlightDeclarationAnswer | null;
  notifySubscribers: boolean;
};

export type HighlightWizardForm = {
  url: string;
  models: HighlightModelRef[];
  clipCount: string;
  clipMinSeconds: string;
  clipMaxSeconds: string;
  categories: HighlightCategory[];
  aspect: HighlightAspect;
  outputLanguage: Locale;
  userNote: string;
  /** "Instructions for the AI" about titles, descriptions and tags. */
  styleInstructions: string;
  publish: HighlightPublishForm;
};

export type HighlightFormPatch = (patch: Partial<HighlightWizardForm>) => void;

export type HighlightStepInput = {
  step: HighlightWizardStep;
  form: HighlightWizardForm;
  limits: HighlightLimitsView;
  hasProbe: boolean;
};

export type HighlightBlockerInput = {
  availability: HighlightYoutubeAvailability;
  accountId: string;
  rightsAccepted: boolean;
  declarations: ReadonlyArray<HighlightDeclarationAnswer | null>;
};

export type HighlightClipCopy = { title: string; description: string; tags: string };

export type HighlightClipCopyErrors = {
  title: string | null;
  description: string | null;
  tags: string | null;
};

export type UseHighlightConfigResult = {
  config: HighlightConfigResponse | null;
  isLoading: boolean;
  isError: boolean;
  retry: () => void;
};

export type UseHighlightHistoryResult = {
  jobs: HighlightJobSummary[];
  isLoading: boolean;
  isError: boolean;
  hasMore: boolean;
  isLoadingMore: boolean;
  loadMore: () => void;
  retry: () => void;
};

export type UseHighlightContinueResult = {
  isContinuing: boolean;
  continueJob: () => void;
};

export type UseHighlightJobDeleteResult = {
  pendingId: string | null;
  isDeleting: boolean;
  ask: (jobId: string) => void;
  dismiss: () => void;
  confirm: () => void;
};

/** The "Previous jobs" tab (ADR pending): finished/failed/cancelled jobs, paged by cursor, searched server-side. */
export type UseHighlightPreviousJobsResult = {
  jobs: HighlightJobSummary[];
  isLoading: boolean;
  isError: boolean;
  /** True while a page is being read; the page on screen stays until the next one arrives. */
  isFetching: boolean;
  /** 1-based; only this page is rendered. */
  page: number;
  pageSize: number;
  hasPrevious: boolean;
  hasNext: boolean;
  goPrevious: () => void;
  goNext: () => void;
  setPageSize: (size: number) => void;
  /** What the user is typing; debounced before it reaches the server. */
  search: string;
  setSearch: (value: string) => void;
  retry: () => void;
};

export type UseHighlightsPageResult = {
  /** The public page that explains Highlight Studio, in the app's language. */
  aboutHref: string;
  t: TranslateFunction;
  locale: string;
  config: UseHighlightConfigResult;
  tab: HighlightsPageTab;
  setTab: (tab: HighlightsPageTab) => void;
  history: UseHighlightHistoryResult;
  previousJobs: UseHighlightPreviousJobsResult;
  deletion: UseHighlightJobDeleteResult;
  canCreate: boolean;
  /** Feature access (ADR-242): new work follows it, own jobs stay open. */
  access: FeatureAccessView;
  view: FeaturePageView;
};

export type UseYoutubeAccountsResult = {
  availability: HighlightYoutubeAvailability | null;
  accounts: HighlightYoutubeAccountView[];
  isLoading: boolean;
  isError: boolean;
  retry: () => void;
};

/** The wizard's "pick one of my YouTube videos" (ADR-260): the channel's own uploads, by page. */
export type UseHighlightOwnVideoPickerResult = {
  isOpen: boolean;
  toggle: () => void;
  /** Uploads (the default) or finished live streams. */
  filter: HighlightOwnVideoFilter;
  setFilter: (filter: string) => void;
  /** YouTube said the channel cannot stream live: there is no live list to show. */
  isLiveNotEnabled: boolean;
  videos: HighlightYoutubeVideoView[];
  isLoading: boolean;
  /** A translated sentence, or null when nothing failed. */
  errorMessage: string | null;
  hasMore: boolean;
  isLoadingMore: boolean;
  loadMore: () => void;
  retry: () => void;
  /** Fills the link field with the video's address and runs the normal link check. */
  pick: (videoId: string) => void;
};

export type UseYoutubeConnectionResult = UseYoutubeAccountsResult & {
  t: TranslateFunction;
  locale: string;
  cardRef: (node: HTMLElement | null) => void;
  isAdmin: boolean;
  canConnect: boolean;
  /** False when new work is not allowed: the card only manages channels already connected. */
  isNewWorkAllowed: boolean;
  isConnecting: boolean;
  connect: () => void;
  disconnectId: string | null;
  isDisconnecting: boolean;
  askDisconnect: (accountId: string) => void;
  dismissDisconnect: () => void;
  confirmDisconnect: () => void;
};

export type UseYoutubeCallbackResult = {
  t: TranslateFunction;
  state: HighlightOauthCallbackState;
  channelTitle: string;
  errorMessage: string;
};

/** What the wizard knows about files before the server is asked (from `GET /highlights/config`). */
export type HighlightSourceStepInput = {
  fileSourceEnabled?: boolean;
  maxUploadBytes?: number;
  maxSourceSeconds?: number;
  maxSourceHeight?: number;
  maxSourcePixels?: number;
};

export type UseHighlightSourceStepResult = {
  /** The checked video of the chosen tab: a link check or an uploaded file. */
  probe: HighlightProbeResponse | null;
  isChecking: boolean;
  error: string | null;
  canCheck: boolean;
  setUrl: (url: string) => void;
  check: () => void;
  /** Which way the video comes: a link or a file (ADR-254). */
  tab: HighlightSourceTab;
  setTab: (tab: HighlightSourceTab) => void;
  /** False when an administrator switched file uploads off. */
  fileSourceAvailable: boolean;
  upload: UseHighlightUploadResult;
  /** The link check failed because the video site blocks our server or was too slow. */
  canUploadInstead: boolean;
  uploadInstead: () => void;
  /** Puts one of the user's own YouTube videos in the link field and checks it (ADR-260). */
  pickVideo: (watchUrl: string) => void;
  /** Opens the file tab on the upload a failed job kept (Retry). */
  adoptUpload: (view: HighlightUploadView) => void;
};

export type UseHighlightModelEligibilityResult = {
  groups: GroupedModels[];
  isLoading: boolean;
  isError: boolean;
  /** Some models got no answer, so they are not listed. */
  isPartial: boolean;
  retry: () => void;
};

export type UseHighlightModelStepResult = {
  isError: boolean;
  isPartial: boolean;
  retry: () => void;
  groups: GroupedModels[];
  isLoading: boolean;
  query: string;
  setQuery: (query: string) => void;
  rows: ParallelModelRow[];
  itemContent: (index: number, row: ParallelModelRow) => ReactNode;
  /** `isUnavailable`: the pick can no longer judge for this user and must be replaced. */
  selected: Array<
    HighlightModelRef & { label: string; seesImages: boolean; isUnavailable: boolean }
  >;
  visionCount: number;
  /** The "Sees images" filter of the list. */
  seeingOnly: boolean;
  toggleSeeingOnly: () => void;
  remove: (provider: string, model: string) => void;
};

export type UseHighlightEstimateResult = {
  estimate: HighlightEstimateResponse | null;
  isLoading: boolean;
  error: string | null;
  refresh: () => void;
};

export type UseHighlightStartResult = {
  approvedText: string;
  setApprovedText: (value: string) => void;
  approvedMaxMicroUsd: number | null;
  rightsAccepted: boolean;
  setRightsAccepted: (accepted: boolean) => void;
  blocker: HighlightPublishBlocker | null;
  canStart: boolean;
  isStarting: boolean;
  error: string | null;
  start: () => void;
};

export type UseHighlightNewPageResult = {
  t: TranslateFunction;
  locale: string;
  config: UseHighlightConfigResult;
  form: HighlightWizardForm;
  patch: HighlightFormPatch;
  step: HighlightWizardStep;
  stepIndex: number;
  headingRef: (node: HTMLHeadingElement | null) => void;
  canGoNext: boolean;
  goNext: () => void;
  goBack: () => void;
  source: UseHighlightSourceStepResult;
  models: UseHighlightModelStepResult;
  youtube: UseYoutubeAccountsResult;
  estimate: UseHighlightEstimateResult;
  start: UseHighlightStartResult;
  retry: UseHighlightRetryResult;
  access: FeatureAccessView;
};

/** `/highlights/new?retry=<jobId>`: the wizard filled in from an unsuccessful job. */
export type UseHighlightRetryResult = {
  isRetry: boolean;
  isError: boolean;
  isPrefilled: boolean;
  sourceNote: HighlightRetrySourceNote | null;
  reload: () => void;
};

export type HighlightRetryApplied = {
  isApplied: boolean;
  sourceNote: HighlightRetrySourceNote | null;
};

export type HighlightRetryStepInput = {
  form: HighlightWizardForm;
  limits: HighlightLimitsView;
  models: UseHighlightModelStepResult;
};

export type HighlightRetryInput = {
  /** False until the user may start new work and the config is read. */
  enabled: boolean;
  config: HighlightConfigResponse | null;
  locale: string;
  form: HighlightWizardForm;
  patch: HighlightFormPatch;
  source: UseHighlightSourceStepResult;
  models: UseHighlightModelStepResult;
  stepIndex: number;
  goTo: (step: HighlightWizardStep) => void;
};

export type HighlightStreamState = {
  health: SseConnectionHealth | null;
  activity: HighlightActivityData[];
};

export type UseHighlightJobResult = {
  job: HighlightJobDetail | null;
  clips: HighlightClipView[];
  isLoading: boolean;
  isError: boolean;
  isNotFound: boolean;
  isClipsLoading: boolean;
  isClipsError: boolean;
  isLost: boolean;
  isReconnecting: boolean;
  activity: HighlightActivityData[];
  refresh: () => void;
};

export type UseHighlightJobActionsResult = {
  confirmingCancel: boolean;
  isCancelling: boolean;
  askCancel: () => void;
  dismissCancel: () => void;
  confirmCancel: () => void;
  resumeText: string;
  setResumeText: (value: string) => void;
  canResume: boolean;
  isResuming: boolean;
  resume: () => void;
};

export type HighlightPublishTarget = { clipId: string | null };

export type UseHighlightJobPageResult = {
  access: FeatureAccessView;
  t: TranslateFunction;
  locale: string;
  config: UseHighlightConfigResult;
  data: UseHighlightJobResult;
  actions: UseHighlightJobActionsResult;
  deletion: UseHighlightJobDeleteResult;
  sort: HighlightClipSort;
  setSort: (sort: HighlightClipSort) => void;
  category: HighlightCategory | null;
  setCategory: (category: HighlightCategory | null) => void;
  visibleClips: HighlightClipView[];
  categories: HighlightCategory[];
  playingClipId: string | null;
  setPlayingClipId: (clipId: string | null) => void;
  publishTarget: HighlightPublishTarget | null;
  openPublish: (target: HighlightPublishTarget) => void;
  closePublish: () => void;
  tiktok: UseHighlightTiktokEntryResult;
  /** The plan's monthly usage limit is reached: a paused job cannot resume yet. */
  isUsageLimitReached: boolean;
};

export type UseHighlightClipEditResult = {
  isEditing: boolean;
  copy: HighlightClipCopy;
  errors: HighlightClipCopyErrors;
  isSaving: boolean;
  open: () => void;
  close: () => void;
  change: (patch: Partial<HighlightClipCopy>) => void;
  save: () => void;
};

/** The new-cut form as typed (ADR-280). */
export type HighlightRecutDraft = {
  start: string;
  end: string;
  aspect: HighlightRenditionAspect;
  framing: HighlightClipFraming;
  captions: boolean;
};

/** What is wrong with the form: a dictionary key and its values. */
export type HighlightRecutProblem = { key: string; params?: Record<string, string | number> };

export type UseHighlightClipRecutResult = {
  /** Null while the form is closed. */
  draft: HighlightRecutDraft | null;
  problem: HighlightRecutProblem | null;
  isSubmitting: boolean;
  open: () => void;
  close: () => void;
  change: (patch: Partial<HighlightRecutDraft>) => void;
  submit: () => void;
};

export type UseHighlightClipCardResult = {
  t: TranslateFunction;
  locale: string;
  posterRef: (node: HTMLElement | null) => void;
  posterUrl: string | null;
  downloadingAspect: HighlightRenditionAspect | null;
  download: (aspect: HighlightRenditionAspect) => void;
  edit: UseHighlightClipEditResult;
  recut: UseHighlightClipRecutResult;
  confirmingDelete: boolean;
  isDeleting: boolean;
  askDelete: () => void;
  dismissDelete: () => void;
  confirmDelete: () => void;
};

/** The maybe clips of one job: the list, the price of a pick and the one being confirmed. */
export type UseHighlightMaybesResult = {
  t: TranslateFunction;
  locale: string;
  items: HighlightMaybeView[];
  isLoading: boolean;
  isError: boolean;
  refresh: () => void;
  /** The job may start a pick now (finished, source kept, a place left). */
  canPick: boolean;
  /** A pick is being made: the server allows one at a time, so the others wait. */
  isBusy: boolean;
  /** What a pick costs, as money, or the "no charge" text. */
  priceText: string;
  /** The confirm dialog's text: the price, and the raised maximum when the job's own is too low. */
  confirmDescription: string;
  confirming: HighlightMaybeView | null;
  isPicking: boolean;
  askPick: (item: HighlightMaybeView) => void;
  dismiss: () => void;
  confirm: () => void;
};

export type UseHighlightClipPlayerResult = {
  t: TranslateFunction;
  aspect: HighlightRenditionAspect | null;
  aspects: HighlightRenditionAspect[];
  setAspect: (aspect: HighlightRenditionAspect) => void;
  videoUrl: string | null;
  captionsUrl: string | null;
  hasError: boolean;
  onMediaError: () => void;
};

export type UseHighlightPublicationRowResult = {
  t: TranslateFunction;
  locale: string;
  /** The set publish time while it is still ahead, else null. */
  scheduledFor: string | null;
  isBusy: boolean;
  cancel: () => void;
  confirmingRetry: boolean;
  retry: () => void;
  dismissRetry: () => void;
  confirmRetry: () => void;
  changeVisibility: (visibility: HighlightVisibility) => void;
};

export type HighlightPublishDialogInput = {
  job: HighlightJobDetail;
  clips: HighlightClipView[];
  target: HighlightPublishTarget;
  rightsVersion: string;
  onClose: () => void;
};

export type UseHighlightPublishDialogResult = {
  t: TranslateFunction;
  youtube: UseYoutubeAccountsResult;
  form: HighlightPublishForm;
  patch: (patch: Partial<HighlightPublishForm>) => void;
  aspect: HighlightRenditionAspect | null;
  aspects: HighlightRenditionAspect[];
  setAspect: (aspect: HighlightRenditionAspect) => void;
  needsRights: boolean;
  rightsAccepted: boolean;
  setRightsAccepted: (accepted: boolean) => void;
  blocker: HighlightPublishBlocker | null;
  schedule: UseHighlightPublishScheduleResult;
  isSubmitting: boolean;
  error: string | null;
  submit: () => void;
};

/** One provider's sign-in callback: where it lands and how its code is exchanged. */
export type HighlightOauthExchangeInput<T> = {
  path: string;
  queryKey: (state: string) => readonly string[];
  accountsKey: readonly string[];
  exchange: (request: { code: string; state: string }) => Promise<T>;
};

export type HighlightOauthExchangeResult<T> = {
  state: HighlightOauthCallbackState;
  data: T | null;
  error: Error | null;
};

export type HighlightOauthCallback = {
  state: HighlightOauthCallbackState;
  request: { code: string; state: string } | null;
};

export type HighlightStartInput = {
  config: HighlightConfigResponse | null;
  probe: HighlightProbeResponse | null;
  form: HighlightWizardForm;
  estimate: HighlightEstimateResponse | null;
  userId: string;
  onPriceChanged: () => void;
  /** Told which source token the new job was made from. */
  onJobCreated: (probeToken: string) => void;
  t: TranslateFunction;
};

export type HighlightPublishSubmit = {
  send: (request: HighlightCreatePublicationRequest) => void;
  isSubmitting: boolean;
  error: string | null;
};
