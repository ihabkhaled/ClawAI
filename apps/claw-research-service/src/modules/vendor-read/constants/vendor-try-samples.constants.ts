import { PlatformReadKind } from '../enums/platform-read-kind.enum';

/**
 * The safe sample an admin Try or Test sends to a vendor row, one per kind of read. Each is a public, stable, famous
 * account, video, post or topic, so a pass proves the row's real path and nothing of a user is ever sent. A sample
 * is a link for a link read, a handle or channel for a profile read, and search words for a search read (the
 * Instagram hashtag read turns the words into one tag, as a job does). An admin may type another in the Try panel.
 */
export const VENDOR_TRY_SAMPLES: ReadonlyMap<PlatformReadKind, string> = new Map([
  [PlatformReadKind.YOUTUBE_TRANSCRIPT, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'],
  [PlatformReadKind.YOUTUBE_COMMENTS, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'],
  [
    PlatformReadKind.REDDIT_POST,
    'https://www.reddit.com/r/IAmA/comments/z1c9z/i_am_barack_obama_president_of_the_united_states/',
  ],
  [PlatformReadKind.PAGE_READER, 'https://example.com/'],
  [PlatformReadKind.YOUTUBE_SEARCH, 'python tutorial'],
  [PlatformReadKind.REDDIT_SEARCH, 'python'],
  [PlatformReadKind.TIKTOK_SEARCH, 'cooking'],
  [PlatformReadKind.TELEGRAM_CHANNEL, 'durov'],
  [PlatformReadKind.THREADS_PROFILE, 'zuck'],
  [PlatformReadKind.INSTAGRAM_PROFILE, 'instagram'],
  [PlatformReadKind.X_PROFILE, 'nasa'],
  [PlatformReadKind.SUBSTACK_POSTS, 'lenny'],
  [PlatformReadKind.X_SEARCH, 'nasa'],
  [PlatformReadKind.FACEBOOK_SEARCH, 'nasa'],
  [PlatformReadKind.INSTAGRAM_HASHTAG, 'nasa'],
  [PlatformReadKind.LINKEDIN_SEARCH, 'artificial intelligence'],
]);

/** invariant(privacy): the longest sample text an admin may type into the Try panel (a link, a handle or search words). */
export const VENDOR_TRY_SAMPLE_MAX_CHARS = 300;

/** invariant(wire): the prefix of the one-off id a Try or Test is counted under, so it can never be mistaken for a job's. */
export const VENDOR_TRY_JOB_PREFIX = 'admin-try:';

/** invariant(unit): the longest excerpt of an item shown in a Try result. */
export const VENDOR_TRY_SNIPPET_MAX_CHARS = 300;

/** The fixed sentences a Try shows when a vendor row did not deliver: never a word of the vendor's reply. */
export const VENDOR_TRY_MESSAGES = {
  cap: 'The money cap for a check was reached, so nothing was asked.',
  counter: 'The money counter could not be read, so nothing was asked.',
  credit: 'The vendor account is out of credit.',
  notPublic: 'The sample is not a public link this row can read.',
  keyMissing: 'No vendor key is stored for this row.',
  rejected: 'The vendor refused the key or the request.',
  rate: 'The vendor is rate limiting this key. Try again in a minute.',
  slow: 'The vendor did not answer in time.',
  unreadable: 'The vendor answered, but not in the shape this row expects.',
  failed: 'The vendor could not be reached or did not answer.',
  refused: 'The vendor refused this request',
  notFound: 'The vendor does not know this sample. Type another one',
  vendorError: 'The vendor had an error. Try again later',
  badInput: 'The vendor did not accept this input',
} as const;
