import { PLAN_LIMIT_FAILURE_CODE } from '../../../common/constants/plan-limit.constants';
import { VideoFailureCode } from '../../../common/enums';
import {
  IMAGE_PROVIDER_GROK,
  VIDEO_MODEL_GEMINI_AUTO,
  VIDEO_MODEL_GROK_AUTO,
  VIDEO_PROVIDER_GEMINI,
  VIDEO_PROVIDER_GROK,
} from '../../../common/constants';

/** Injection tokens of the ports (the runner never imports a vendor or HTTP client). */
export const VIDEO_MONEY_PORT = 'VIDEO_MONEY_PORT';
export const VIDEO_JUDGE_PORT = 'VIDEO_JUDGE_PORT';
export const VIDEO_SHOT_RUNNER_PORT = 'VIDEO_SHOT_RUNNER_PORT';
export const VIDEO_VOICE_PORT = 'VIDEO_VOICE_PORT';
export const VIDEO_MUSIC_PORT = 'VIDEO_MUSIC_PORT';
export const VIDEO_COMPOSE_PORT = 'VIDEO_COMPOSE_PORT';
export const VIDEO_PICTURE_PORT = 'VIDEO_PICTURE_PORT';
export const VIDEO_FILE_KEEPER_PORT = 'VIDEO_FILE_KEEPER_PORT';
export const VIDEO_CLOCK = 'VIDEO_CLOCK';
export const VIDEO_PROJECT_STORE = 'VIDEO_PROJECT_STORE';
export const VIDEO_SETTINGS = 'VIDEO_SETTINGS';

/** One vendor of a ladder. The ladder is the order they are tried in; a model with no price row is skipped. */
export interface FilmRung {
  provider: string;
  model: string;
  /** Output heights the vendor really makes. A wanted height is rounded UP to the next one it makes. */
  heights: readonly number[];
}

// Seeded default order (PLAN-V2 2.2). The admin order of the lists arrives with the model catalogue slice (V07);
// until then this is the one place the order lives, and `videoPriceKey` + auth decide whether a rung is priced.
const GROK_LITE: FilmRung = {
  provider: VIDEO_PROVIDER_GROK,
  model: VIDEO_MODEL_GROK_AUTO,
  heights: [480, 720, 1080],
};
const OMNI: FilmRung = {
  provider: VIDEO_PROVIDER_GEMINI,
  model: VIDEO_MODEL_GEMINI_AUTO,
  heights: [360, 720, 1080],
};
const GROK_15: FilmRung = {
  provider: VIDEO_PROVIDER_GROK,
  model: 'grok-imagine-video-1.5',
  heights: [480, 720],
};

export const FILM_LADDER_NORMAL: readonly FilmRung[] = [GROK_LITE, OMNI];
export const FILM_LADDER_BEST: readonly FilmRung[] = [OMNI, GROK_15];

// invariant(vendor): Google lets us ask about this many Omni clips a day; the admin number is `media.video.vendorClipsPerDay`.
export const RATE_LIMITED_PROVIDERS: readonly string[] = [VIDEO_PROVIDER_GEMINI];

// invariant(wire): the finished video is MP4; the card plays it directly.
export const VIDEO_OUTPUT_FPS = 30;
// invariant(wire): the join engine makes 480, 720 or 1080; a 360 request is joined at 480.
export const JOIN_MIN_HEIGHT = 480;
// invariant(security): a delivered file smaller than this is not a video.
export const VIDEO_MIN_OUTPUT_BYTES = 1024;
// invariant(wire): the voice and music rows are single rows with these scene ids.
export const VOICE_SCENE_ID = 'voice';
export const MUSIC_SCENE_ID = 'music';
export const END_CARD_SCENE_ID = 'end-card';
// invariant(brand): the free video ends with this card (rule 66 / owner decision 2026-12-24 item 8).
export const END_CARD_HEADING = 'ClawAI';
export const END_CARD_BODY = 'claw-ai.co';
// invariant(wire): the join engine's own cap on burned-in captions (its setting convert.assemble.maxCaptions defaults to this).
export const ASSEMBLE_MAX_CAPTIONS = 200;
// invariant(speech): used only when a voice vendor reports no length; a real length always wins. Roughly 15 spoken characters a second.
export const FALLBACK_SPEECH_CHARS_PER_SECOND = 15;
// invariant(wire): the vendor's own frame is taken from the middle of a clip for the judge.
export const JUDGE_FRAME_AT_HALF = 0.5;
// invariant(wire): ref names of the money units.
/** The one shot a preflight prices: there is no story yet. */
export const PREFLIGHT_SHOT_REF = 'preflight';
export const UNIT_VOICE_REF = 'voice';
export const UNIT_MUSIC_REF = 'music';

export const VIDEO_PROJECT_ERRORS = {
  NOT_FOUND: 'VIDEO_PROJECT_NOT_FOUND',
  OFF: 'VIDEO_PROJECTS_OFF',
  NO_CREDIT: 'VIDEO_NO_CREDIT',
  NOT_ON_PLAN: 'VIDEO_NOT_ON_PLAN',
  QUOTE_EXPIRED: 'VIDEO_QUOTE_EXPIRED',
  ALREADY_RUNNING: 'VIDEO_ALREADY_RUNNING',
  QUEUE_FULL: 'VIDEO_QUEUE_FULL',
  MONEY_UNAVAILABLE: 'VIDEO_MONEY_UNAVAILABLE',
  NOT_RETRYABLE: 'VIDEO_NOT_RETRYABLE',
  SHOTS_NOT_KEPT: 'VIDEO_SHOTS_NOT_KEPT',
  INVALID: 'VIDEO_INVALID',
} as const;

/** The internal reasons a shot or a project ends; stored in `errorCode`. */
export const VIDEO_END_CODES = {
  CANCELLED_IN_FLIGHT: 'CANCELLED_IN_FLIGHT',
  VENDOR_STATE_UNKNOWN: 'VENDOR_STATE_UNKNOWN',
  VENDOR_REFUSED: 'VENDOR_REFUSED',
  VENDOR_FAILED: 'VENDOR_FAILED',
  VENDOR_LIMIT: 'VENDOR_LIMIT',
  JUDGE_REJECTED: 'JUDGE_REJECTED',
  UNAVAILABLE: 'UNAVAILABLE',
  DRAWN_INSTEAD: 'DRAWN_INSTEAD',
  ASSEMBLE_FAILED: 'ASSEMBLE_FAILED',
  SCENE_UNAVAILABLE: 'SCENE_UNAVAILABLE',
  TIMED_OUT: 'TIMED_OUT',
  CRASHED: 'CRASHED',
  COMPOSE_OFF: 'COMPOSE_OFF',
  STOPPED: 'STOPPED',
  UNSAFE: 'UNSAFE',
  PICTURE_FAILED: 'PICTURE_FAILED',
  VOICE_TOO_LONG: 'VOICE_TOO_LONG',
  /** The user's monthly plan limit: nothing else is bought and the project ends. */
  PLAN_LIMIT: PLAN_LIMIT_FAILURE_CODE,
} as const;

// invariant(wire): the one model drawn-scene pictures are made with: it has a price per picture, so the quote, the
// hold and the charge are the same number. A token-priced model could charge more than was quoted.
export const VIDEO_PICTURE_PROVIDER = IMAGE_PROVIDER_GROK;
export const VIDEO_PICTURE_MODEL = 'grok-imagine-image';
// invariant(wire): ref of a picture in the quote and the cost book.
export const UNIT_PICTURE_REF_PREFIX = 'picture:';
// invariant(wire): the hold of a picture is `video-picture:<row id>`, so an undelivered video can give it back.
export const PICTURE_HOLD_PREFIX = 'video-picture:';
// invariant(speech): the hold ids of the audio chain are `video-voice:<row id>` / `video-music:<row id>` plus a suffix.
export const VOICE_HOLD_PREFIX = 'video-voice:';
// invariant(speech): see VOICE_HOLD_PREFIX
export const MUSIC_HOLD_PREFIX = 'video-music:';
// invariant(wire): the join and drawing engines refuse a voice longer than the picture by more than 0.5 or 1 second.
export const VOICE_FIT_TOLERANCE_MS = 500;
// invariant(wire): the words that keep a generated scene picture free of text and logos.
export const PICTURE_PROMPT_LEAD =
  'An illustration for one scene of a short video. No words, no letters, no logos. The scene is about:';
// invariant(format): the picture size asked for each video shape.
export const PICTURE_SIZES: Readonly<
  Record<'16:9' | '9:16' | '1:1', { width: number; height: number }>
> = {
  '16:9': { width: 1280, height: 720 },
  '9:16': { width: 720, height: 1280 },
  '1:1': { width: 1024, height: 1024 },
};

// invariant(unit): milliseconds in a second.
export const MS_PER_SECOND = 1000;
// invariant(unit): micro-dollars in a cent.
export const MICRO_PER_CENT = 10_000;
// invariant(security): the lease is renewed this many times per lease length, so one slow call never loses it.
export const RENEWALS_PER_LEASE = 3;
// invariant(wire): rows one sweep handles; the next tick takes the rest.
export const SWEEP_BATCH = 50;
// invariant(security): the most moves the voice or the music row makes in one run.
export const AUDIO_STEP_LIMIT = 8;
// invariant(security): the most moves one scene can make in one run (3 vendors, remakes, drawn). A bug never loops forever.
export const SCENE_STEP_LIMIT = 60;
// invariant(wire): the longest words put on a drawn replacement card.
export const FALLBACK_HEADING_CHARS = 60;
export const FALLBACK_BODY_CHARS = 160;
// invariant(wire): the longest prompt sent to a filming vendor, characters and place included.
export const VENDOR_PROMPT_MAX_CHARS = 2_000;
// invariant(wire): the longest music prompt.
export const MUSIC_PROMPT_MAX_CHARS = 300;
// invariant(wire): idempotency key prefix of a project made again from an old one.
export const RETRY_KEY_PREFIX = 'retry:';

// The vendor cannot or will not make this clip now; the next vendor of the ladder is tried and nothing is remade here.
export const NEXT_VENDOR_CODES: readonly string[] = [
  VideoFailureCode.CONTENT_REJECTED,
  VideoFailureCode.MODEL_UNAVAILABLE,
  VideoFailureCode.PROVIDER_REJECTED,
  VideoFailureCode.PROVIDER_AUTH_FAILED,
  VideoFailureCode.PROVIDER_CREDITS_DEPLETED,
  VideoFailureCode.PROVIDER_QUOTA_EXCEEDED,
  VideoFailureCode.PROVIDER_UNAVAILABLE,
  VideoFailureCode.CONNECTOR_NOT_CONFIGURED,
  'VIDEO_LENGTH_NOT_SUPPORTED',
  'VIDEO_SHAPE_NOT_SUPPORTED',
  'VIDEO_SIZE_NOT_SUPPORTED',
  'VIDEO_PROVIDER_DISABLED',
  'UNSUPPORTED_VIDEO_PROVIDER',
];
