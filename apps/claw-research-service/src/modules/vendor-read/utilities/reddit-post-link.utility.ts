const REDDIT_HOSTS: ReadonlySet<string> = new Set([
  'reddit.com',
  'www.reddit.com',
  'old.reddit.com',
  'np.reddit.com',
]);
/** invariant(wire): a community name and a post id as Reddit spells them. */
const COMMUNITY = /^[A-Za-z0-9_]{2,21}$/u;
const POST_ID = /^[a-z0-9]{4,10}$/iu;

/** The two parts a Reddit post read needs, from a public post link; null for any other link. */
export function redditPostParts(link: string): { subreddit: string; postId: string } | null {
  try {
    const url = new URL(link);
    if (!REDDIT_HOSTS.has(url.hostname.toLowerCase())) {
      return null;
    }
    const [, r, subreddit, comments, postId] = url.pathname.split('/');
    return r?.toLowerCase() !== 'r' ||
      comments?.toLowerCase() !== 'comments' ||
      subreddit === undefined ||
      postId === undefined ||
      !COMMUNITY.test(subreddit) ||
      !POST_ID.test(postId)
      ? null
      : { subreddit, postId: postId.toLowerCase() };
  } catch {
    return null;
  }
}
