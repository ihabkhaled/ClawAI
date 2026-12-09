export const SOCIAL_MAX_HTML_CHARS = 400_000;
export const SOCIAL_MAX_COUNT_PARTS = 6;
export const SOCIAL_WARNING_NO_ALT = 'some images have no alt text';

export const BLUESKY_HOST = 'bsky.app';
export const BLUESKY_API_HOST = 'public.api.bsky.app';
export const BLUESKY_ACTOR =
  /^(?:did:(?:plc|web):[a-z0-9._:%-]{1,200}|[a-z0-9][a-z0-9.-]{0,252})$/iu;
export const BLUESKY_RKEY = /^[a-z0-9]{10,16}$/iu;
export const BLUESKY_REPLY_DEPTH = 1;

export const MASTODON_HOSTS: readonly string[] = [
  'mastodon.social',
  'mastodon.online',
  'fosstodon.org',
  'hachyderm.io',
  'infosec.exchange',
  'mstdn.social',
];
export const MASTODON_ACCOUNT = /^@[\w.@-]{1,300}$/u;
export const MASTODON_USER = /^[\w.-]{1,60}$/u;
export const MASTODON_ID = /^\d{1,24}$/u;

export const TELEGRAM_HOST = 't.me';
export const TELEGRAM_CHANNEL = /^[A-Za-z][\w]{3,31}$/u;
export const TELEGRAM_POST_ID = /^\d{1,12}$/u;
export const TELEGRAM_RESERVED: ReadonlySet<string> = new Set([
  'joinchat',
  'addstickers',
  'share',
  'proxy',
  'login',
]);

export const REDDIT_FETCH_HOST = 'www.reddit.com';
export const REDDIT_HOSTS: readonly string[] = ['reddit.com', 'old.reddit.com', 'np.reddit.com'];
export const REDDIT_SHORT_HOST = 'redd.it';
export const REDDIT_ID = /^[a-z0-9]{4,10}$/iu;
export const REDDIT_SUBREDDIT = /^[\w]{2,21}$/u;
export const REDDIT_REMOVED_BODIES: ReadonlySet<string> = new Set(['[deleted]', '[removed]']);

export const THREADS_HOSTS: readonly string[] = ['www.threads.net', 'www.threads.com'];
export const THREADS_USER = /^@[\w.]{1,30}$/u;
export const THREADS_CODE = /^[\w-]{5,30}$/u;

export const INSTAGRAM_HOST = 'www.instagram.com';
export const INSTAGRAM_CODE = /^[\w-]{5,20}$/u;
export const INSTAGRAM_KINDS: readonly string[] = ['p', 'reel', 'reels', 'tv'];
export const INSTAGRAM_USER = /^[\w.]{1,30}$/u;
export const INSTAGRAM_DESCRIPTION =
  /^([\d.,]+[KMkm]?) likes?,\s*([\d.,]+[KMkm]?) comments?\s*-\s*(\S+?) on ([A-Za-z]+ \d{1,2}, \d{4}):\s*["“](.*)["”]\.?$/su;

export const FACEBOOK_HOSTS: readonly string[] = ['www.facebook.com', 'fb.watch'];
export const FACEBOOK_SHORT_HOST = 'fb.watch';
export const FACEBOOK_PAGE = /^[\w.-]{3,80}$/u;
export const FACEBOOK_CODE = /^[\w-]{3,80}$/u;
export const FACEBOOK_RESERVED: ReadonlySet<string> = new Set([
  'login',
  'help',
  'policies',
  'privacy',
  'legal',
  'about',
  'ads',
  'business',
  'dialog',
  'sharer',
  'plugins',
  'recover',
  'r.php',
  'settings',
  'groups',
  'marketplace',
  'gaming',
  'events',
  'messages',
  'watch',
  'reel',
]);
export const FACEBOOK_GENERIC_TITLES: ReadonlySet<string> = new Set([
  'facebook',
  'log into facebook',
  'facebook - log in or sign up',
  'facebook – log in or sign up',
  'facebook - login or sign up',
]);

export const LINKEDIN_HOST = 'www.linkedin.com';
export const LINKEDIN_SLUG = /^[\w%.~-]{2,200}$/u;
export const LINKEDIN_ACTIVITY = /^urn:li:(?:activity|share|ugcPost):\d{6,25}$/u;
export const LINKEDIN_AUTHWALL = /authwall|sign in to view|join linkedin|log ?in to linkedin/iu;
export const LINKEDIN_GENERIC_TITLE = /^(?:linkedin|sign up|log ?in|join linkedin)\b/iu;

export const TWITCH_HOSTS: readonly string[] = ['www.twitch.tv', 'clips.twitch.tv'];
export const TWITCH_CLIPS_HOST = 'clips.twitch.tv';
export const TWITCH_CHANNEL = /^[A-Za-z0-9_]{3,25}$/u;
export const TWITCH_SLUG = /^[\w-]{5,100}$/u;
export const TWITCH_RESERVED: ReadonlySet<string> = new Set([
  'directory',
  'videos',
  'p',
  'settings',
  'downloads',
  'jobs',
  'turbo',
  'store',
  'search',
  'login',
  'signup',
  'friends',
  'subscriptions',
  'inventory',
  'wallet',
  'drops',
  'messages',
]);

export const KICK_HOST = 'kick.com';
export const KICK_CHANNEL = /^[\w-]{3,25}$/u;
export const KICK_CLIP = /^[\w-]{5,80}$/u;
export const KICK_RESERVED: ReadonlySet<string> = new Set([
  'categories',
  'browse',
  'search',
  'video',
  'videos',
  'following',
  'dashboard',
  'api',
  'terms-of-service',
  'privacy-policy',
  'community-guidelines',
  'support',
  'clips',
]);

export const BILIBILI_API_HOST = 'api.bilibili.com';
export const BILIBILI_BVID = /^BV[0-9A-Za-z]{10}$/u;
export const BILIBILI_MISSING_CODES: ReadonlySet<number> = new Set([-404, 62002, 62004, 62012]);
export const BILIBILI_BLOCK_CODES: ReadonlySet<number> = new Set([-403, -412, -352]);
