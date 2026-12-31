/** Where a page names its own picture, best first. */
export const PAGE_PICTURE_OG_KEYS = ['image:secure_url', 'image', 'image:url'] as const;
export const PAGE_PICTURE_TWITTER_KEYS = ['image', 'image:src'] as const;

// invariant(wire): the longest picture address kept, equal to file-service's WEB_PICTURE_MAX_URL_CHARS.
export const PAGE_PICTURE_MAX_URL_CHARS = 2_048;
// invariant(wire): pages asked about in one call; chat-service stores at most this many sources per answer.
export const PAGE_PICTURES_MAX_URLS = 50;
