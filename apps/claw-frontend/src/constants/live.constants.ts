import {
  LiveCaptureError,
  LiveCaptureSource,
  LiveCaptureState,
  LiveContextBriefField,
  LiveVisionBilling,
  LiveExportFormat,
  LiveFeedEventKind,
  LiveHighlightType,
  LiveMode,
  LivePlatform,
  LivePolicyNumberField,
  LiveSessionState,
  LiveRunFailureCode,
  LiveStatusCode,
  LiveStatusTone,
} from '@/enums/live.enum';
import { ResolvedTheme } from '@/enums/theme.enum';
import type {
  LiveContextBrief,
  LiveContextBriefFieldOption,
  LiveServerPullPlatform,
} from '@/types/live-admin.types';
import type {
  LiveCaptureCopy,
  LiveCaptureMachine,
  LiveDisplayMediaOptions,
  LiveEmbedView,
  LiveExportOption,
  LiveFeedState,
  LiveModeOption,
  LivePlaybackSnapshot,
  LivePolicyNumberFieldOption,
  LiveStatusPresentation,
} from '@/types/live.types';

/** Every path the live-service exposes to the browser (architecture doc section 9). */
export const LIVE_API = {
  CONFIG: '/live/config',
  RESOLVE: '/live/sources/resolve',
  SESSIONS: '/live/sessions',
  SESSION: (id: string): string => `/live/sessions/${id}`,
  HEARTBEAT: (id: string): string => `/live/sessions/${id}/heartbeat`,
  APPROVE_CREDITS: (id: string): string => `/live/sessions/${id}/approve-credits`,
  STREAM: (id: string): string => `/live/sessions/${id}/stream`,
  CLOSE_BEACON: (id: string): string => `/live/sessions/${id}/close`,
  AUDIO: (id: string): string => `/live/sessions/${id}/audio`,
  HLS_PLAYLIST: (streamId: string): string => `/live/streams/${streamId}/hls/index.m3u8`,
  HISTORY: '/live/history',
  HISTORY_ITEM: (id: string): string => `/live/history/${id}`,
  HISTORY_EVENTS: (id: string): string => `/live/history/${id}/events`,
  HISTORY_EXPORT: (id: string): string => `/live/history/${id}/export`,
  EVENT_VERSIONS: (id: string): string => `/live/events/${id}/versions`,
  EVENT_ENHANCE: (id: string): string => `/live/events/${id}/enhance`,
  USAGE: '/live/usage',
  ADMIN_OVERVIEW: '/live/admin/overview',
  ADMIN_STOP_RUN: (id: string): string => `/live/admin/runs/${id}/stop`,
  ADMIN_POLICY: '/live/admin/policy',
  ADMIN_POLICY_ROLLBACK: '/live/admin/policy/rollback',
  ADMIN_USER_USAGE: (userId: string): string =>
    `/live/admin/users/${encodeURIComponent(userId)}/usage`,
} as const;

/** Heartbeat cadence; the server detaches a viewer after 30 s of silence. */
export const LIVE_HEARTBEAT_INTERVAL_MS = 10_000;

/** Fallback live latency when the player cannot report one (about three HLS target durations). */
export const LIVE_DEFAULT_LATENCY_MS = 15_000;

/** Behind the live edge by more than this shows "Jump to live". */
export const LIVE_BEHIND_THRESHOLD_MS = 20_000;

/** The feed only auto-scrolls when the reader is this close to the bottom. */
export const LIVE_AUTO_SCROLL_THRESHOLD_PX = 48;

/** Captions kept in memory for one modal; older ones live in history. */
export const LIVE_MAX_CAPTIONS = 400;

/**
 * How long a caption in another language waits for its translation before the original is shown
 * instead. Until then it is not shown at all, so the viewer never reads the original and then sees
 * it swapped (2026-11-24). The server batches translations within 3 s; a model call adds a few more.
 */
export const LIVE_CAPTION_TRANSLATION_WAIT_MS = 30_000;
/** A card in another language waits this long for its translation before the original is shown (marked). */
export const LIVE_CARD_TRANSLATION_WAIT_MS = 45_000;
/**
 * The script each non-Latin viewer language is written in: a card's text must be mostly in it to
 * count as "in the viewer's language". Every other language is Latin-script.
 */
export const LIVE_LANGUAGE_SCRIPT_PATTERNS: Readonly<Record<string, RegExp>> = {
  ar: /\p{Script=Arabic}/gu,
  fa: /\p{Script=Arabic}/gu,
  ur: /\p{Script=Arabic}/gu,
  ru: /\p{Script=Cyrillic}/gu,
  uk: /\p{Script=Cyrillic}/gu,
  hi: /\p{Script=Devanagari}/gu,
  th: /\p{Script=Thai}/gu,
  zh: /\p{Script=Han}/gu,
  ja: /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/gu,
  ko: /\p{Script=Hangul}/gu,
  he: /\p{Script=Hebrew}/gu,
  el: /\p{Script=Greek}/gu,
};
export const LIVE_LATIN_LETTER_PATTERN = /\p{Script=Latin}/gu;
export const LIVE_ANY_LETTER_PATTERN = /\p{L}/gu;
/** Share of a text's letters that must be in the viewer's script. */
export const LIVE_LANGUAGE_MIN_SCRIPT_SHARE = 0.5;

/** Splits a language tag into its subtags: `pt-BR`, `zh_Hant`. */
export const LIVE_LANGUAGE_SUBTAG_SEPARATOR = /[-_]/u;

export const LIVE_HLS_MIME_TYPE = 'application/vnd.apple.mpegurl';

export const LIVE_JSON_MIME_TYPE = 'application/json';

export const LIVE_SSE_OPTIONS = { jitterRatio: 0.3, resetAttemptsAfterLive: true } as const;

export const LIVE_SECONDS_PER_MINUTE = 60;

export const LIVE_MS_PER_SECOND = 1000;

export const LIVE_PERCENT = 100;

export const LIVE_ADMIN_DAYS_OPTIONS: ReadonlyArray<number> = [1, 7, 30];

export const LIVE_ADMIN_DEFAULT_DAYS = 7;

export const LIVE_EXPORT_FILENAME_PREFIX = 'clawai-live';

export const LIVE_MODE_OPTIONS: ReadonlyArray<LiveModeOption> = [
  { mode: LiveMode.AUDIO, labelKey: 'live.page.modeAudio' },
  { mode: LiveMode.AUDIO_VISION, labelKey: 'live.page.modeAudioVision' },
  { mode: LiveMode.SMART_AUTO, labelKey: 'live.page.modeSmartAuto' },
];

export const LIVE_EXPORT_OPTIONS: ReadonlyArray<LiveExportOption> = [
  { format: LiveExportFormat.PDF, labelKey: 'live.history.exportPdf', extension: 'pdf' },
  { format: LiveExportFormat.MARKDOWN, labelKey: 'live.history.exportMarkdown', extension: 'md' },
  { format: LiveExportFormat.TXT, labelKey: 'live.history.exportTxt', extension: 'txt' },
];

export const LIVE_STATUS_PRESENTATION: Record<LiveStatusCode, LiveStatusPresentation> = {
  [LiveStatusCode.CONNECTING]: {
    titleKey: 'live.status.connectingTitle',
    descriptionKey: 'live.status.connectingDescription',
    tone: LiveStatusTone.INFO,
  },
  [LiveStatusCode.ANALYZING]: {
    titleKey: 'live.status.analyzingTitle',
    descriptionKey: 'live.status.analyzingDescription',
    tone: LiveStatusTone.INFO,
  },
  [LiveStatusCode.PAUSED]: {
    titleKey: 'live.status.pausedTitle',
    descriptionKey: 'live.status.pausedDescription',
    tone: LiveStatusTone.NEUTRAL,
  },
  [LiveStatusCode.DELAYED]: {
    titleKey: 'live.status.delayedTitle',
    descriptionKey: 'live.status.delayedDescription',
    tone: LiveStatusTone.WARNING,
  },
  [LiveStatusCode.RECOVERING]: {
    titleKey: 'live.status.recoveringTitle',
    descriptionKey: 'live.status.recoveringDescription',
    tone: LiveStatusTone.WARNING,
  },
  [LiveStatusCode.FREE_EXHAUSTED]: {
    titleKey: 'live.status.freeExhaustedTitle',
    descriptionKey: 'live.status.freeExhaustedDescription',
    tone: LiveStatusTone.WARNING,
  },
  [LiveStatusCode.CREDITS_REQUIRED]: {
    titleKey: 'live.status.creditsRequiredTitle',
    descriptionKey: 'live.status.creditsRequiredDescription',
    tone: LiveStatusTone.WARNING,
  },
  [LiveStatusCode.GRACE]: {
    titleKey: 'live.status.graceTitle',
    descriptionKey: 'live.status.graceDescription',
    tone: LiveStatusTone.WARNING,
  },
  [LiveStatusCode.EXHAUSTED]: {
    titleKey: 'live.status.exhaustedTitle',
    descriptionKey: 'live.status.exhaustedDescription',
    tone: LiveStatusTone.DANGER,
  },
  [LiveStatusCode.UNSUPPORTED]: {
    titleKey: 'live.status.unsupportedTitle',
    descriptionKey: 'live.status.unsupportedDescription',
    tone: LiveStatusTone.NEUTRAL,
  },
  [LiveStatusCode.CAPACITY]: {
    titleKey: 'live.status.capacityTitle',
    descriptionKey: 'live.status.capacityDescription',
    tone: LiveStatusTone.DANGER,
  },
  [LiveStatusCode.ENDED]: {
    titleKey: 'live.status.endedTitle',
    descriptionKey: 'live.status.endedDescription',
    tone: LiveStatusTone.NEUTRAL,
  },
  [LiveStatusCode.FAILED]: {
    titleKey: 'live.status.failedTitle',
    descriptionKey: 'live.status.failedDescription',
    tone: LiveStatusTone.DANGER,
  },
  [LiveStatusCode.COMPLETED]: {
    titleKey: 'live.status.completedTitle',
    descriptionKey: 'live.status.completedDescription',
    tone: LiveStatusTone.NEUTRAL,
  },
};

/** Token classes per tone; text stays `foreground`, so contrast is the theme's own (>= 4.5:1). */
/**
 * The accent stripe on the start edge of a feed card (2026-11-24 redesign): summaries in the brand
 * colour, highlights in the warning tone, visual notes and gaps in the info tone. Theme tokens only.
 */
export const LIVE_CARD_ACCENT_CLASSES: Record<LiveFeedEventKind, string> = {
  [LiveFeedEventKind.SUMMARY]: 'border-s-primary',
  [LiveFeedEventKind.HIGHLIGHT]: 'border-s-warning',
  [LiveFeedEventKind.FINAL]: 'border-s-success',
  [LiveFeedEventKind.REPORT]: 'border-s-success',
  [LiveFeedEventKind.CONTEXT]: 'border-s-info',
  [LiveFeedEventKind.VISUAL]: 'border-s-info',
  [LiveFeedEventKind.GAP]: 'border-s-border',
};

/** A tab of the AI Analysis panel: a row on a mouse, an icon over a short label on touch. */
export const LIVE_PANEL_TAB_CLASS =
  'touch:min-h-12 touch:flex-col touch:gap-0.5 touch:px-1 touch:text-[11px] data-[state=active]:text-primary gap-1.5 rounded-lg px-2 text-xs sm:text-sm';

/** Importance is shown as up to three dots, never as the words "Importance 3". */
export const LIVE_IMPORTANCE_DOTS: ReadonlyArray<number> = [1, 2, 3];

export const LIVE_STATUS_TONE_CLASSES: Record<LiveStatusTone, string> = {
  [LiveStatusTone.INFO]: 'border-border bg-muted/60 text-foreground',
  [LiveStatusTone.WARNING]: 'border-warning/60 bg-warning/10 text-foreground',
  [LiveStatusTone.DANGER]: 'border-destructive/60 bg-destructive/10 text-foreground',
  [LiveStatusTone.NEUTRAL]: 'border-border bg-card/60 text-foreground',
};

/** The status a session state starts the banner at (create returns a state, not a status code). */
export const LIVE_SESSION_STATE_STATUS: Record<LiveSessionState, LiveStatusCode> = {
  [LiveSessionState.CONNECTING]: LiveStatusCode.CONNECTING,
  [LiveSessionState.ACTIVE]: LiveStatusCode.ANALYZING,
  [LiveSessionState.PAUSED]: LiveStatusCode.PAUSED,
  [LiveSessionState.CREDITS_REQUIRED]: LiveStatusCode.CREDITS_REQUIRED,
  [LiveSessionState.GRACE]: LiveStatusCode.GRACE,
  [LiveSessionState.EXHAUSTED]: LiveStatusCode.EXHAUSTED,
  [LiveSessionState.UNSUPPORTED]: LiveStatusCode.UNSUPPORTED,
  [LiveSessionState.DETACHED]: LiveStatusCode.COMPLETED,
};

/** Statuses that ask the viewer to approve paid minutes. */
export const LIVE_CREDIT_STATUSES: ReadonlySet<LiveStatusCode> = new Set([
  LiveStatusCode.CREDITS_REQUIRED,
  LiveStatusCode.FREE_EXHAUSTED,
]);

/** Server statuses that win over the local "paused" state. */
export const LIVE_SERVER_DOMINANT_STATUSES: ReadonlySet<LiveStatusCode> = new Set([
  LiveStatusCode.FREE_EXHAUSTED,
  LiveStatusCode.CREDITS_REQUIRED,
  LiveStatusCode.GRACE,
  LiveStatusCode.EXHAUSTED,
  LiveStatusCode.UNSUPPORTED,
  LiveStatusCode.CAPACITY,
  LiveStatusCode.ENDED,
  LiveStatusCode.FAILED,
  LiveStatusCode.COMPLETED,
]);

/** After one of these the stream produces nothing new, so the SSE stops reconnecting. */
export const LIVE_TERMINAL_STATUSES: ReadonlySet<LiveStatusCode> = new Set([
  LiveStatusCode.ENDED,
  LiveStatusCode.FAILED,
  LiveStatusCode.COMPLETED,
  LiveStatusCode.UNSUPPORTED,
]);

export const LIVE_HIGHLIGHT_TYPE_KEYS: Record<LiveHighlightType, string> = {
  [LiveHighlightType.DECISION]: 'live.highlight.decision',
  [LiveHighlightType.ANNOUNCEMENT]: 'live.highlight.announcement',
  [LiveHighlightType.DEMONSTRATION]: 'live.highlight.demonstration',
  [LiveHighlightType.KEY_STATEMENT]: 'live.highlight.keyStatement',
  [LiveHighlightType.QUESTION]: 'live.highlight.question',
  [LiveHighlightType.MILESTONE]: 'live.highlight.milestone',
  [LiveHighlightType.OTHER]: 'live.highlight.other',
};

export const LIVE_FEED_KIND_KEYS: Record<LiveFeedEventKind, string> = {
  [LiveFeedEventKind.SUMMARY]: 'live.card.kindSummary',
  [LiveFeedEventKind.HIGHLIGHT]: 'live.card.kindHighlight',
  [LiveFeedEventKind.VISUAL]: 'live.card.kindVisual',
  [LiveFeedEventKind.GAP]: 'live.card.kindGap',
  [LiveFeedEventKind.FINAL]: 'live.card.kindFinal',
  [LiveFeedEventKind.REPORT]: 'live.card.kindReport',
  [LiveFeedEventKind.CONTEXT]: 'live.card.kindContext',
};

export const LIVE_EMPTY_FEED_STATE: LiveFeedState = {
  captions: [],
  captionTranslations: {},
  cardTranslations: {},
  cards: [],
  highlights: [],
  status: LiveStatusCode.CONNECTING,
  usage: null,
};

/** Before the video has a frame: nothing is revealed (no event has startAt <= 0). */
export const LIVE_EMPTY_PLAYBACK: LivePlaybackSnapshot = {
  playbackAt: 0,
  isPaused: true,
  seekable: null,
  liveEdgeAt: null,
};

/** The numeric fields of the admin policy form, in display order. */
export const LIVE_POLICY_NUMBER_FIELDS: ReadonlyArray<LivePolicyNumberFieldOption> = [
  {
    field: LivePolicyNumberField.RECORDED_VIDEO_MAX_MINUTES,
    labelKey: 'featureAccess.liveAdmin.recordedVideoMax',
  },
  { field: LivePolicyNumberField.GRACE_SECONDS, labelKey: 'live.admin.graceSeconds' },
  { field: LivePolicyNumberField.MAX_ACTIVE_STREAMS, labelKey: 'live.admin.maxActiveStreams' },
  { field: LivePolicyNumberField.MAX_SESSIONS_PER_USER, labelKey: 'live.admin.maxSessionsPerUser' },
  {
    field: LivePolicyNumberField.SESSIONS_PER_USER_PER_HOUR,
    labelKey: 'live.admin.sessionsPerUserPerHour',
  },
  { field: LivePolicyNumberField.DAILY_BUDGET_USD, labelKey: 'live.admin.dailyBudget' },
  {
    field: LivePolicyNumberField.BUDGET_SOFT_STOP_PERCENT,
    labelKey: 'live.admin.budgetSoftStopPercent',
  },
];

/** live-service refuses YouTube @handle links with this code (paste the video or /channel/UC… link). */
export const LIVE_YOUTUBE_HANDLE_ERROR_CODE = 'LIVE_YOUTUBE_HANDLE_UNSUPPORTED';
/** A recorded video longer than the live policy allows (3 hours by default). */
export const LIVE_RECORDED_TOO_LONG_ERROR_CODE = 'LIVE_RECORDED_TOO_LONG';

/** Where "Watch on YouTube" points; the embed URL carries the video or channel id. */
export const LIVE_YOUTUBE_WATCH_URL = 'https://www.youtube.com/watch?v=';
export const LIVE_YOUTUBE_CHANNEL_URL = 'https://www.youtube.com/channel/';
export const LIVE_YOUTUBE_CHANNEL_EMBED_SEGMENT = 'live_stream';

/** live-service refuses Discord links with this code (Go Live streams have no public link). */
export const LIVE_DISCORD_PRIVATE_ERROR_CODE = 'LIVE_DISCORD_PRIVATE';

/** Platform names are brands: shown as is in every language. */
export const LIVE_PLATFORM_NAMES: Record<LivePlatform, string> = {
  [LivePlatform.YOUTUBE]: 'YouTube',
  [LivePlatform.TWITCH]: 'Twitch',
  [LivePlatform.KICK]: 'Kick',
  [LivePlatform.FACEBOOK]: 'Facebook',
  [LivePlatform.TIKTOK]: 'TikTok',
  [LivePlatform.INSTAGRAM]: 'Instagram',
  [LivePlatform.RUMBLE]: 'Rumble',
  [LivePlatform.BIGO]: 'BIGO LIVE',
  [LivePlatform.LINKEDIN]: 'LinkedIn',
  [LivePlatform.DISCORD]: 'Discord',
  [LivePlatform.TELEGRAM]: 'Telegram',
  [LivePlatform.BILIBILI]: 'Bilibili',
  [LivePlatform.CHZZK]: 'CHZZK',
  [LivePlatform.SOOP]: 'SOOP',
  [LivePlatform.NIMO]: 'Nimo TV',
  [LivePlatform.DAILYMOTION]: 'Dailymotion',
  [LivePlatform.X]: 'X',
  [LivePlatform.VIMEO]: 'Vimeo',
  [LivePlatform.TROVO]: 'Trovo',
  [LivePlatform.DLIVE]: 'DLive',
  [LivePlatform.HUYA]: 'Huya',
  [LivePlatform.DOUYU]: 'Douyu',
  [LivePlatform.DOUYIN]: 'Douyin',
  [LivePlatform.TWITCASTING]: 'TwitCasting',
  [LivePlatform.NICONICO]: 'Niconico',
  [LivePlatform.PICARTO]: 'Picarto',
  [LivePlatform.ODYSEE]: 'Odysee',
  [LivePlatform.RUTUBE]: 'Rutube',
  [LivePlatform.VK]: 'VK Video',
  [LivePlatform.OK]: 'OK.ru',
  [LivePlatform.REDDIT]: 'Reddit',
  [LivePlatform.STREAMABLE]: 'Streamable',
  [LivePlatform.NAVER_TV]: 'Naver TV',
  [LivePlatform.KAKAO_TV]: 'Kakao TV',
  [LivePlatform.WEIBO]: 'Weibo',
  [LivePlatform.SHOWROOM]: 'SHOWROOM',
  [LivePlatform.LIVE17]: '17LIVE',
  [LivePlatform.MIXCLOUD]: 'Mixcloud',
  [LivePlatform.BLUESKY]: 'Bluesky',
  [LivePlatform.VK_PLAY_LIVE]: 'VK Video Live',
  [LivePlatform.PEERTUBE]: 'PeerTube',
  [LivePlatform.STEAM]: 'Steam',
  [LivePlatform.GOODGAME]: 'GoodGame',
  [LivePlatform.YOUNOW]: 'YouNow',
  [LivePlatform.RAIPLAY]: 'RaiPlay',
  [LivePlatform.RAIPLAY_SOUND]: 'RaiPlay Sound',
  [LivePlatform.BFMTV]: 'BFMTV',
  [LivePlatform.CBS_NEWS]: 'CBS News',
  [LivePlatform.LRT]: 'LRT',
  [LivePlatform.FRANCE_TV]: 'France TV',
  [LivePlatform.ROYA]: 'Roya TV',
  [LivePlatform.MATCH_TV]: 'Match TV',
  [LivePlatform.RTVC_PLAY]: 'RTVC Play',
  [LivePlatform.TUNEIN]: 'TuneIn',
  [LivePlatform.WEBCAMERA_PL]: 'WebCamera.pl',
  [LivePlatform.TED]: 'TED',
  [LivePlatform.SOUNDCLOUD]: 'SoundCloud',
  [LivePlatform.BANDCAMP]: 'Bandcamp',
  [LivePlatform.ARCHIVE_ORG]: 'Internet Archive',
  [LivePlatform.NINEGAG]: '9GAG',
  [LivePlatform.PINTEREST]: 'Pinterest',
  [LivePlatform.BITCHUTE]: 'BitChute',
  [LivePlatform.GOOGLE_DRIVE]: 'Google Drive',
  [LivePlatform.DROPBOX]: 'Dropbox',
  [LivePlatform.LOOM]: 'Loom',
  [LivePlatform.SPREAKER]: 'Spreaker',
  [LivePlatform.APPLE_PODCASTS]: 'Apple Podcasts',
  [LivePlatform.MEDAL]: 'Medal',
  [LivePlatform.UN_WEB_TV]: 'UN Web TV',
  [LivePlatform.ZHIHU]: 'Zhihu',
  [LivePlatform.CNN]: 'CNN',
  [LivePlatform.VIDLII]: 'VidLii',
  [LivePlatform.FLICKR]: 'Flickr',
  [LivePlatform.ACFUN]: 'AcFun',
  [LivePlatform.IMGUR]: 'Imgur',
};

// ─── Browser tab-audio capture (batch 2) ─────────────────────────────────────

/** Same-origin AudioWorklet module (public/worklets), registered under this processor name. */
export const LIVE_CAPTURE_WORKLET_URL = '/worklets/live-capture-processor.js';
export const LIVE_CAPTURE_PROCESSOR_NAME = 'live-capture-processor';

/** The server takes PCM16 mono 16 kHz WAV chunks of 1 to 8 s, at least 3 s apart. */
export const LIVE_CAPTURE_SAMPLE_RATE = 16_000;
export const LIVE_CAPTURE_CHUNK_SECONDS = 6;
export const LIVE_WAV_HEADER_BYTES = 44;
export const LIVE_WAV_MIME_TYPE = 'audio/wav';
export const LIVE_CHUNK_START_HEADER = 'X-Chunk-Start-At';

/** How often the feed reveal clock ticks for a capture session (cross-origin players expose no time). */
export const LIVE_WALL_CLOCK_TICK_MS = 1000;

/** Raw tab audio: the browser's voice processing would damage speech recognition of a stream. */
export const LIVE_CAPTURE_DISPLAY_MEDIA_OPTIONS: LiveDisplayMediaOptions = {
  video: true,
  audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  preferCurrentTab: true,
  selfBrowserSurface: 'include',
  systemAudio: 'include',
};

/**
 * Raw microphone audio for the phone fallback. Echo cancellation MUST stay off: it would cancel the
 * stream's own sound coming out of the speaker, which is exactly what is being analyzed.
 */
export const LIVE_CAPTURE_MIC_CONSTRAINTS: MediaStreamConstraints = {
  audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
};

/** The capture panel and consent dialog copy for each audio source. */
export const LIVE_CAPTURE_COPY: Record<LiveCaptureSource, LiveCaptureCopy> = {
  [LiveCaptureSource.TAB]: {
    analyzeKey: 'live.capture.analyze',
    requestingKey: 'live.capture.requesting',
    capturingKey: 'live.capture.capturing',
    hintKey: null,
    consentTitleKey: 'live.capture.consentTitle',
    consentDescriptionKey: 'live.capture.consentDescription',
    consentKeys: [
      'live.capture.consentShare',
      'live.capture.consentAudioOnly',
      'live.capture.consentOwnViewing',
      'live.capture.consentBilling',
    ],
    consentConfirmKey: 'live.capture.consentConfirm',
  },
  [LiveCaptureSource.MICROPHONE]: {
    analyzeKey: 'live.capture.analyzeMic',
    requestingKey: 'live.capture.requestingMic',
    capturingKey: 'live.capture.capturingMic',
    hintKey: 'live.capture.micHint',
    consentTitleKey: 'live.capture.consentMicTitle',
    consentDescriptionKey: 'live.capture.consentMicDescription',
    consentKeys: [
      'live.capture.consentMicAudio',
      'live.capture.consentMicNothingElse',
      'live.capture.consentOwnViewing',
      'live.capture.consentMicBilling',
    ],
    consentConfirmKey: 'live.capture.consentMicConfirm',
  },
};

/** Why a run failed: each reason has its own message under the FAILED title. */
export const LIVE_RUN_FAILURE_DESCRIPTION_KEYS: Record<LiveRunFailureCode, string> = {
  [LiveRunFailureCode.FAILED]: 'live.status.failedDescription',
  [LiveRunFailureCode.RECORDING_TOO_LARGE]: 'live.status.failedTooLargeDescription',
  [LiveRunFailureCode.MEDIA_REJECTED]: 'live.status.failedRejectedDescription',
  [LiveRunFailureCode.MEDIA_UNUSABLE]: 'live.status.failedUnusableDescription',
  [LiveRunFailureCode.SCAN_UNAVAILABLE]: 'live.status.failedScanUnavailableDescription',
  [LiveRunFailureCode.SOURCE_UNREACHABLE]: 'live.status.failedSourceDescription',
};

/** A one-click summary reads as "Summarizing…" then "Summary ready", never as a stream. */
export const LIVE_SUMMARY_STATUS_PRESENTATION: Partial<
  Record<LiveStatusCode, LiveStatusPresentation>
> = {
  [LiveStatusCode.ANALYZING]: {
    titleKey: 'live.summary.workingTitle',
    descriptionKey: 'live.summary.workingDescription',
    tone: LiveStatusTone.INFO,
  },
  [LiveStatusCode.ENDED]: {
    titleKey: 'live.summary.readyTitle',
    descriptionKey: 'live.summary.readyDescription',
    tone: LiveStatusTone.NEUTRAL,
  },
};

/** A recorded video that played to its end says so, not "stream ended". */
export const LIVE_RECORDED_STATUS_PRESENTATION: Partial<
  Record<LiveStatusCode, LiveStatusPresentation>
> = {
  [LiveStatusCode.ENDED]: {
    titleKey: 'live.modal.videoEndedTitle',
    descriptionKey: 'live.modal.videoEndedDescription',
    tone: LiveStatusTone.NEUTRAL,
  },
};

/**
 * The platform player's frame: 16:9, or 9:16 for a vertical video (reel, short, TikTok), centred and
 * held to 36% of a phone's height so the status line and the analysis stay visible below it.
 */
export const LIVE_PLAYER_FRAME_CLASSES = {
  landscape: 'aspect-video w-full',
  portrait: 'aspect-[9/16] h-[36dvh] max-w-full self-center md:h-[70dvh]',
} as const;

/** A one-click summary reveals every event at once (its media time runs ahead of the wall clock). */
export const LIVE_REVEAL_ALL_AT = Number.MAX_SAFE_INTEGER;

/** A BROWSER_CAPTURE resolution's reasonCode when the server could not read the stream itself. */
export const LIVE_SERVER_PULL_UNAVAILABLE_REASON = 'SERVER_PULL_UNAVAILABLE';

/**
 * Every platform server pull may read (mirrors claw-live-service): all but Discord, which has no
 * public link. The admin switch stores this whole list when on and `[]` when off.
 */
/** Live-service defaults for fields an older policy version does not carry. */
export const LIVE_RECORDED_VIDEO_DEFAULT_SECONDS = 10_800;
export const LIVE_CONTEXT_BRIEF_DEFAULTS: LiveContextBrief = {
  enabled: true,
  maxKeywords: 300,
  maxQueries: 12,
  researchDepth: 3,
  refreshSeconds: 900,
  minTranscriptChars: 600,
};
export const LIVE_RECORDED_VIDEO_MAX_MINUTES = 720;
export const LIVE_PLAN_CONCURRENT_SESSIONS_LIMIT = 100;
export const LIVE_TWITCH_CLIENT_ID_PATTERN = /^[\dA-Za-z]{0,64}$/u;

/** Ranges of `contextBrief.*` (live-service's policy schema). */
export const LIVE_CONTEXT_BRIEF_FIELDS: ReadonlyArray<LiveContextBriefFieldOption> = [
  { field: LiveContextBriefField.MAX_KEYWORDS, min: 20, max: 500 },
  { field: LiveContextBriefField.MAX_QUERIES, min: 1, max: 12 },
  { field: LiveContextBriefField.RESEARCH_DEPTH, min: 0, max: 5 },
  { field: LiveContextBriefField.REFRESH_SECONDS, min: 300, max: 7200 },
  { field: LiveContextBriefField.MIN_TRANSCRIPT_CHARS, min: 100, max: 20_000 },
];

export const LIVE_VISION_BILLING_LABEL_KEYS: Readonly<Record<LiveVisionBilling, string>> = {
  [LiveVisionBilling.ACTUAL_COST]: 'featureAccess.liveAdmin.visionActualCost',
  [LiveVisionBilling.INCLUDED]: 'featureAccess.liveAdmin.visionIncluded',
};

export const LIVE_SERVER_PULL_PLATFORMS: ReadonlyArray<LiveServerPullPlatform> = [
  LivePlatform.YOUTUBE,
  LivePlatform.TWITCH,
  LivePlatform.KICK,
  LivePlatform.FACEBOOK,
  LivePlatform.TIKTOK,
  LivePlatform.INSTAGRAM,
  LivePlatform.RUMBLE,
  LivePlatform.BIGO,
  LivePlatform.LINKEDIN,
  LivePlatform.TELEGRAM,
  LivePlatform.BILIBILI,
  LivePlatform.CHZZK,
  LivePlatform.SOOP,
  LivePlatform.NIMO,
  LivePlatform.DAILYMOTION,
  LivePlatform.X,
  LivePlatform.VIMEO,
  LivePlatform.TROVO,
  LivePlatform.DLIVE,
  LivePlatform.HUYA,
  LivePlatform.DOUYU,
  LivePlatform.DOUYIN,
  LivePlatform.TWITCASTING,
  LivePlatform.NICONICO,
  LivePlatform.PICARTO,
  LivePlatform.ODYSEE,
  LivePlatform.RUTUBE,
  LivePlatform.VK,
  LivePlatform.OK,
  LivePlatform.REDDIT,
  LivePlatform.STREAMABLE,
  LivePlatform.NAVER_TV,
  LivePlatform.KAKAO_TV,
  LivePlatform.WEIBO,
  LivePlatform.SHOWROOM,
  LivePlatform.LIVE17,
  LivePlatform.MIXCLOUD,
  LivePlatform.BLUESKY,
  LivePlatform.VK_PLAY_LIVE,
  LivePlatform.PEERTUBE,
  LivePlatform.STEAM,
  LivePlatform.GOODGAME,
  LivePlatform.YOUNOW,
  LivePlatform.RAIPLAY,
  LivePlatform.RAIPLAY_SOUND,
  LivePlatform.BFMTV,
  LivePlatform.CBS_NEWS,
  LivePlatform.LRT,
  LivePlatform.FRANCE_TV,
  LivePlatform.ROYA,
  LivePlatform.MATCH_TV,
  LivePlatform.RTVC_PLAY,
  LivePlatform.TUNEIN,
  LivePlatform.WEBCAMERA_PL,
  LivePlatform.TED,
  LivePlatform.SOUNDCLOUD,
  LivePlatform.BANDCAMP,
  LivePlatform.ARCHIVE_ORG,
  LivePlatform.NINEGAG,
  LivePlatform.PINTEREST,
  LivePlatform.BITCHUTE,
  LivePlatform.GOOGLE_DRIVE,
  LivePlatform.DROPBOX,
  LivePlatform.LOOM,
  LivePlatform.SPREAKER,
  LivePlatform.APPLE_PODCASTS,
  LivePlatform.MEDAL,
  LivePlatform.UN_WEB_TV,
  LivePlatform.ZHIHU,
  LivePlatform.CNN,
  LivePlatform.VIDLII,
  LivePlatform.FLICKR,
  LivePlatform.ACFUN,
  LivePlatform.IMGUR,
];

/** A status in this set stops the capture: nothing more would be analyzed or billed. */
export const LIVE_CAPTURE_STOP_STATUSES: ReadonlySet<LiveStatusCode> = new Set([
  LiveStatusCode.EXHAUSTED,
  LiveStatusCode.CREDITS_REQUIRED,
  LiveStatusCode.FREE_EXHAUSTED,
  LiveStatusCode.ENDED,
  LiveStatusCode.FAILED,
  LiveStatusCode.COMPLETED,
  LiveStatusCode.UNSUPPORTED,
]);

/** Upload answers that mean the session can no longer take audio (stop instead of sending more). */
export const LIVE_CAPTURE_FATAL_UPLOAD_STATUSES: ReadonlySet<number> = new Set([404, 409, 422]);

export const LIVE_CAPTURE_ERROR_KEYS: Record<LiveCaptureError, string> = {
  [LiveCaptureError.NO_AUDIO]: 'live.capture.errorNoAudio',
  [LiveCaptureError.DENIED]: 'live.capture.errorDenied',
  [LiveCaptureError.MIC_DENIED]: 'live.capture.errorMicDenied',
  [LiveCaptureError.UNSUPPORTED]: 'live.capture.errorUnsupported',
  [LiveCaptureError.UPLOAD]: 'live.capture.errorUpload',
};

export const LIVE_CAPTURE_IDLE: LiveCaptureMachine = { state: LiveCaptureState.IDLE, error: null };

export const LIVE_EMPTY_EMBED_VIEW: LiveEmbedView = {
  playerUrl: null,
  chatUrl: null,
  chatColorScheme: ResolvedTheme.DARK,
  watchUrl: null,
  platformName: null,
};

/** A report line that starts with a video time (`0:44 `, `1:02:03 `), then an optional dash. */
/** Cards whose body is headed sections (blank line between them), drawn as such. */
export const LIVE_SECTIONED_CARD_KINDS: ReadonlySet<LiveFeedEventKind> = new Set([
  LiveFeedEventKind.REPORT,
  LiveFeedEventKind.CONTEXT,
]);

export const LIVE_REPORT_CLOCK_LINE = /^([\d:]{4,8}) (.*)$/u;
/** The time itself: `m:ss`, `mm:ss` or `h:mm:ss`. */
export const LIVE_REPORT_CLOCK = /^\d{1,2}:\d{2}$|^\d{1,2}:\d{2}:\d{2}$/u;
/** The dash between a moment's time and its text. */
export const LIVE_REPORT_MOMENT_DASH = '— ';
/** A blank line between two sections of the report body. */
export const LIVE_REPORT_SECTION_BREAK = /\n{2,}/u;
