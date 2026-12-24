import type { VideoProjectReplyKey } from '../../video-director/types/video-project-replies.types';

/** image-service's door for video projects (service token; the user id travels in the body). */
export const VIDEO_PROJECT_INTERNAL_PATH = '/api/v1/internal/video-projects';

// invariant(format): the joining engine's frame rate, the same for every drawn video
export const VIDEO_PROJECT_MOTION_FPS = 30;

// invariant(format): the drawing engine's look when the user named none; the user's `style` wins
export const VIDEO_PROJECT_DEFAULT_STYLE = 'clean';

// invariant(format): the picture shape asked when the user named none (the same default as one clip)
export const VIDEO_PROJECT_DEFAULT_SHAPE = '16:9';

// invariant(format): the heights the drawing engine takes; a smaller ask is drawn at the smallest
export const VIDEO_PROJECT_MOTION_HEIGHTS = [480, 720, 1080] as const;

/** Refusal codes that mean "the user cannot have this video now", said as one sentence each. */
export const VIDEO_PROJECT_REFUSAL_REPLY: ReadonlyMap<string, VideoProjectReplyKey> = new Map<
  string,
  VideoProjectReplyKey
>([
  ['NOT_AVAILABLE', 'notAvailable'],
  ['SHAPE_OFF', 'notAvailable'],
  ['LOOK_OFF', 'notAvailable'],
  ['NOT_ON_PLAN', 'notAvailable'],
  ['PLATFORM_CAP', 'notAvailable'],
  ['MONEY_UNAVAILABLE', 'notAvailable'],
  ['TOO_LONG', 'tooLong'],
  ['OVER_MAX_COST', 'tooLong'],
  ['UNPRICED', 'unpriced'],
  ['NO_CREDIT', 'noCredit'],
  ['FREE_USED', 'freeUsed'],
  ['FREE_NOT_ALLOWED', 'freeNeedsDrawn'],
  ['INVALID_STORYBOARD', 'couldNotWrite'],
]);

// invariant(display): the card shows the request in one line; the full text stays in the user's own message
export const VIDEO_PROJECT_PROMPT_CARD_CHARS = 300;

/** The token-ledger workflow and hold-key prefix of the storyboard call made with the user's own chat model. */
export const VIDEO_DIRECTOR_WORKFLOW = 'video-director';
