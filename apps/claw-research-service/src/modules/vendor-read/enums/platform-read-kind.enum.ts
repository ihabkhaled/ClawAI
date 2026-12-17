/** Which public thing a PLATFORM_READ row reads. Stored in the row's `publicConfig.read.what`. */
export enum PlatformReadKind {
  /** The row takes a public link and returns text for it. */
  YOUTUBE_TRANSCRIPT = 'YOUTUBE_TRANSCRIPT',
  YOUTUBE_COMMENTS = 'YOUTUBE_COMMENTS',
  REDDIT_POST = 'REDDIT_POST',
  PAGE_READER = 'PAGE_READER',
  /** The row takes search words, a handle or a channel name and returns public posts. */
  YOUTUBE_SEARCH = 'YOUTUBE_SEARCH',
  REDDIT_SEARCH = 'REDDIT_SEARCH',
  TIKTOK_SEARCH = 'TIKTOK_SEARCH',
  TELEGRAM_CHANNEL = 'TELEGRAM_CHANNEL',
  THREADS_PROFILE = 'THREADS_PROFILE',
  INSTAGRAM_PROFILE = 'INSTAGRAM_PROFILE',
  X_PROFILE = 'X_PROFILE',
  SUBSTACK_POSTS = 'SUBSTACK_POSTS',
  X_SEARCH = 'X_SEARCH',
  FACEBOOK_SEARCH = 'FACEBOOK_SEARCH',
  INSTAGRAM_HASHTAG = 'INSTAGRAM_HASHTAG',
  LINKEDIN_SEARCH = 'LINKEDIN_SEARCH',
}

/** How a row is called: with a public link, or with search words. */
export enum PlatformReadMode {
  LINK = 'LINK',
  SEARCH = 'SEARCH',
}

/** The platforms a vendor row can name. One admin switch each; Facebook also has its own money cap. */
export enum VendorPlatform {
  YOUTUBE = 'YOUTUBE',
  REDDIT = 'REDDIT',
  TIKTOK = 'TIKTOK',
  TELEGRAM = 'TELEGRAM',
  THREADS = 'THREADS',
  INSTAGRAM = 'INSTAGRAM',
  X = 'X',
  FACEBOOK = 'FACEBOOK',
  LINKEDIN = 'LINKEDIN',
  SUBSTACK = 'SUBSTACK',
  WEB = 'WEB',
}
