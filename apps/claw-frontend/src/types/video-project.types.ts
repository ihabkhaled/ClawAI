import type {
  VideoProjectActionFailure,
  VideoProjectErrorCode,
  VideoProjectKind,
  VideoProjectNotice,
  VideoProjectReadFailure,
  VideoProjectStatus,
  VideoProjectStepKey,
  VideoProjectStepStatus,
} from '@/enums/video-project.enum';

export type VideoProjectStepView = {
  key: VideoProjectStepKey;
  status: VideoProjectStepStatus;
  /** 0 to 100, only read while the step runs. */
  percent?: number;
};

export type VideoProjectShotView = {
  id: string;
  status: VideoProjectStepStatus;
  /** Height of the clip the vendor really made; never the height we sell. */
  sourceHeight?: number;
  /** The shot could not be filmed and a drawn scene took its place. */
  drawnInstead?: boolean;
  canRetry: boolean;
};

/** What the user pays, in integer micro-dollars. The vendor's own price is never part of it. */
export type VideoProjectPriceView = {
  micros: number;
  isEstimate: boolean;
};

/** What went back to the user when a video ended early. Both parts come from the server, never computed here. */
export type VideoProjectRefundView = {
  /** Integer micro-dollars returned to the credit wallet; 0 = nothing was charged or nothing came back. */
  micros: number;
  /** The Free plan's monthly video place was given back too. */
  placeGivenBack: boolean;
};

export type VideoProjectFinalView = {
  height: number;
  seconds: number;
};

export type VideoProjectView = {
  id: string;
  title?: string;
  kind: VideoProjectKind;
  status: VideoProjectStatus;
  steps: VideoProjectStepView[];
  shots: VideoProjectShotView[];
  /** 1 is next; null when the job is not waiting for the render place. */
  queuePosition: number | null;
  price: VideoProjectPriceView | null;
  errorCode: VideoProjectErrorCode | null;
  /** Why there is no voice; absent when there is nothing to say. */
  notice?: VideoProjectNotice;
  /** Set only on a failed or stopped project; absent on older servers. */
  refund?: VideoProjectRefundView | null;
  final: VideoProjectFinalView | null;
  /** Language of the captions track, for example `ar`. */
  captionsLanguage?: string;
};

export type VideoProjectActions = {
  onStart: () => void;
  onStop: () => void;
  onRetry: () => void;
  onRetryShot: (shotId: string) => void;
};

export type VideoProjectCardProps = {
  project: VideoProjectView;
  actions: VideoProjectActions;
  /** A request is in flight: every button is disabled. */
  isBusy?: boolean;
  /** Playable address of the finished video (already authenticated by the caller). */
  videoSrc?: string | null;
  /** Playable address of the captions file, when there is one. */
  captionsSrc?: string | null;
  /** The finished video is still being fetched: the player says so instead of "could not be loaded". */
  isVideoPending?: boolean;
};

export type UseVideoProjectActionsResult = {
  actions: VideoProjectActions;
  /** A write is in flight: every button of the card is disabled. */
  isBusy: boolean;
  /** Why the last write did not go through, or null (the card says so; the project is read again). */
  actionFailure: VideoProjectActionFailure | null;
};

/** What the hook behind one chat video card returns. */
export type UseVideoProjectResult = UseVideoProjectActionsResult & {
  project: VideoProjectView | null;
  /** The first read has not answered yet. */
  isLoading: boolean;
  /** Why the last status read failed past its retries, or null. */
  readFailure: VideoProjectReadFailure | null;
  /** Read the project again now. */
  refresh: () => void;
  videoSrc: string | null;
  captionsSrc: string | null;
  isVideoPending: boolean;
};

export type UseVideoProjectParams = { projectId: string };

export type VideoProjectBubbleProps = { projectId: string };

/** The refund line texts of the card. */
export type VideoProjectRefundText = { given: string; place: string };

export type VideoProjectErrorText = { title: string; hint: string };

export type VideoProjectLocaleTranslation = {
  label: string;
  fallbackTitle: string;
  madeByAi: string;
  kind: Record<VideoProjectKind, string>;
  status: Record<VideoProjectStatus, string>;
  queue: { position: string; next: string };
  progress: { label: string; percent: string };
  steps: Record<VideoProjectStepKey, string>;
  stepStatus: Record<VideoProjectStepStatus, string>;
  notices: Record<VideoProjectNotice, string>;
  shots: {
    heading: string;
    shot: string;
    sourceSize: string;
    drawnInstead: string;
    retry: string;
  };
  price: { label: string; estimate: string; included: string };
  actions: { start: string; stop: string; retry: string; download: string };
  player: {
    label: string;
    captions: string;
    details: string;
    loadFailed: string;
    preparing: string;
  };
  /** The plan limit has no text here: it reuses `chat.limits.planUsage*`. */
  errors: Record<
    Exclude<VideoProjectErrorCode, VideoProjectErrorCode.PLAN_LIMIT>,
    VideoProjectErrorText
  >;
  /** What came back after a failed or stopped video. */
  refund: VideoProjectRefundText;
  /** The card could not be read (the status poll gave up). */
  readFailures: Record<VideoProjectReadFailure, string>;
  /** A Start, Stop or Retry did not go through: one plain line per reason. */
  actionFailures: Record<VideoProjectActionFailure, string>;
  /** The first read has not answered yet. */
  loading: string;
  /** Plans, billing and public help lines for video (shown only after launch). */
  pricing: VideoProjectPricingText;
};

/** The plan, billing and help texts of the video feature (docs/business/media-pricing.md, section 4). */
export type VideoProjectPricingText = {
  /** T1, a paid plan's line. */
  videoCredit: string;
  /** T2, the Free plan's line. */
  freeVideo: string;
  /** Read aloud, pictures, short clips and music are paid from credit, by use. */
  mediaNote: string;
  /** T3, the service fee is already in the price. */
  serviceFee: string;
  /** T4, vendor search and code tools are charged per use. */
  vendorSearchNote: string;
  faqQuestion: string;
  faqAnswer: string;
};

/** What the parts of the card take: the project and the buttons' handlers. */
export type VideoProjectPartProps = {
  project: VideoProjectView;
  actions: VideoProjectActions;
  isBusy: boolean;
};

export type VideoProjectPlayerProps = {
  project: VideoProjectView;
  videoSrc: string | null;
  captionsSrc: string | null;
  isPending: boolean;
};

export type VideoProjectPriceLine = {
  /** The locale key that wraps the amount, or null when the amount stands alone. */
  key: string | null;
  /** The amount, left-to-right isolated, or null for a plan-paid video. */
  amount: string | null;
};

export type VideoProjectQueueLine = {
  key: string;
  params: Record<string, number>;
};

export type VideoProjectPlannedReplyProps = {
  /** The video the reply says it planned; null for any other reply. */
  projectId: string | null;
  children: React.ReactNode;
};

export type VideoProjectReadErrorProps = {
  failure: VideoProjectReadFailure;
  onRefresh: () => void;
};
