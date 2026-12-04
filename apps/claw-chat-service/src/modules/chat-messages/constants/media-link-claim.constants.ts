export const MEDIA_LINK_CLAIM_KEY_PREFIX = 'chat:media-link:claim:';
/** The value while one send is downloading; afterwards the value is the downloaded file's id. */
export const MEDIA_LINK_CLAIM_PENDING = 'pending';
export const MEDIA_LINK_CLAIM_POLL_MS = 500;
/** Longer than a turn's whole budget, so a replica that dies mid-download frees the video again. */
export const MEDIA_LINK_CLAIM_PENDING_TTL_SECONDS = 420;
/** How long a second send or an edit finds the file instead of downloading it again. */
export const MEDIA_LINK_CLAIM_DONE_TTL_SECONDS = 3_600;

export const MEDIA_LINK_CLAIM_SCRIPT = `
local held = redis.call('GET', KEYS[1])
if held then return held end
redis.call('SET', KEYS[1], '${MEDIA_LINK_CLAIM_PENDING}', 'EX', ARGV[1])
return false
`;
export const MEDIA_LINK_CLAIM_DONE_SCRIPT =
  "return redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2])";
export const MEDIA_LINK_CLAIM_RELEASE_SCRIPT = "return redis.call('DEL', KEYS[1])";
