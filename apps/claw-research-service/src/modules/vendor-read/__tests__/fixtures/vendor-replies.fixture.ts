/**
 * Replies in the shape each vendor row's mapping expects, as recorded in the 2026-12-13 trials and written out by
 * hand here (no live call, no real key). Each is hostile-text territory: a spec feeds it through the same reader a
 * live reply goes through.
 */

/** Apify dataset items (a bare list), per actor. */
export const ACTOR_REPLIES: Record<string, unknown> = {
  'apify-x-search': [
    {
      url: 'https://x.com/someone/status/1',
      text: 'First public post about the topic',
      author: { userName: 'someone' },
      createdAt: '2026-12-10T10:00:00.000Z',
    },
    {
      url: 'https://x.com/other/status/2',
      text: 'Second post',
      author: { userName: 'other' },
      createdAt: '2026-12-11T10:00:00.000Z',
    },
  ],
  'apify-facebook-search': [
    {
      facebookUrl: 'https://www.facebook.com/search/posts?q=topic',
      searchType: 'posts',
      postId: '3',
      pageName: 'Some Page',
      url: 'https://www.facebook.com/permalink.php?story_fbid=pfbid03&id=1',
      time: '2026-12-09T08:00:00.000Z',
      text: 'A public page post',
      likes: 4,
    },
  ],
  'apify-instagram-hashtag': [
    {
      url: 'https://www.instagram.com/p/abc/',
      caption: 'A caption #topic',
      ownerUsername: 'someone',
      timestamp: '2026-12-08T08:00:00.000Z',
    },
  ],
  'apify-linkedin-search': [
    {
      linkedinUrl: 'https://www.linkedin.com/posts/someone_topic-1',
      content: 'A public LinkedIn post',
      author: { name: 'Some One' },
      postedAt: { date: '2026-12-07T08:00:00.000Z' },
    },
  ],
  'apify-page-reader': [
    {
      metadata: { title: 'A page', url: 'https://example.org/page' },
      markdown: '# A page\n\nClean text of the page.',
    },
  ],
};

/**
 * Serpent replies, per mapped template, in the shapes recorded in the 2026-12-13 trials: the web search lists use
 * `results`; reddit/search items carry a `permalink` path and no absolute link; x/profile nests its list under
 * `profile`; the transcript and the comments have no link of their own.
 */
export const SERPENT_REPLIES: Record<string, unknown> = {
  'serpent-youtube-transcript': {
    success: true,
    video_id: 'abcdefghijk',
    title: 'A video',
    channel: 'A channel',
    duration_seconds: 600,
    language: 'en',
    is_auto_generated: false,
    available_languages: [{ code: 'en', name: 'English', is_auto_generated: false }],
    segments: [],
    text: 'First line of the talk\nSecond line of the talk',
  },
  'serpent-youtube-comments': {
    success: true,
    video_id: 'abcdefghijk',
    total_comments: 2,
    comments_disabled: false,
    sort: 'newest',
    comments: [
      { comment_id: 'c1', author: 'viewer1', text: 'Great video', published: '2 days ago' },
      { comment_id: 'c2', author: 'viewer2', text: 'Thanks', published: '1 day ago' },
    ],
    next_cursor: 'abc',
  },
  'serpent-youtube-search': {
    success: true,
    query: 'topic',
    type: 'video',
    results: [
      {
        position: 1,
        id: 'abcdefghijk',
        type: 'video',
        title: 'A video',
        description: 'About the topic',
        channelId: 'UC1',
        channelTitle: 'Channel',
        publishedAt: '2026-12-01T00:00:00Z',
        url: 'https://www.youtube.com/watch?v=abcdefghijk',
      },
    ],
    nextPageToken: 'next',
  },
  'serpent-reddit-search': {
    success: true,
    query: 'topic',
    count: 1,
    results: [
      {
        id: '1abcde',
        title: 'A thread',
        author: 'poster',
        subreddit: 'x',
        subreddit_id: 't5_1',
        permalink: '/r/x/comments/1abcde/a_thread/',
        is_nsfw: false,
        position: 1,
      },
    ],
  },
  'serpent-reddit-post': {
    success: true,
    post_id: '1abcde',
    subreddit: 'x',
    total_comments: 2,
    count: 2,
    comments: [
      {
        id: 'k1',
        parent_id: null,
        author: 'commenter',
        body: 'First comment',
        created_at: '2026-12-02T00:00:00Z',
        permalink: '/r/x/comments/1abcde/a_thread/k1/',
      },
      {
        id: 'k2',
        parent_id: 'k1',
        author: 'other',
        body: 'A reply',
        created_at: '2026-12-02T01:00:00Z',
        permalink: '/r/x/comments/1abcde/a_thread/k2/',
      },
    ],
  },
  'serpent-tiktok-search': {
    success: true,
    items: [
      {
        video_id: '1',
        video_url: 'https://www.tiktok.com/@u/video/1',
        description: 'A clip about it',
        created_at: '2026-12-05T00:00:00Z',
        author: { user_id: '9', username: 'u', nickname: 'U' },
      },
    ],
    result_count: 1,
    has_more: true,
    next_cursor: 'c',
    partialResults: { requested: 30, returned: 1 },
  },
  'serpent-telegram-channel': {
    success: true,
    channel: 'chan',
    title: 'Channel',
    posts: [
      {
        id: 10,
        url: 'https://t.me/chan/10',
        date: '2026-12-05T00:00:00Z',
        text: 'News from the channel',
        views: 1200,
        author: 'chan',
      },
    ],
    next_before: 10,
  },
  'serpent-threads-profile': {
    success: true,
    username: 'u',
    posts: [
      {
        id: '1',
        code: 'Abc',
        url: 'https://www.threads.com/@u/post/Abc',
        date: '2026-12-05T00:00:00Z',
        text: 'A thread post',
      },
    ],
  },
  'serpent-instagram-profile': {
    success: true,
    username: 'u',
    recentPosts: [
      {
        shortcode: 'xyz',
        permalink: 'https://www.instagram.com/p/xyz/',
        caption: 'A post',
        timestamp: '2026-12-05T00:00:00Z',
        takenAt: 1_764_892_800,
      },
    ],
  },
  'serpent-x-profile': {
    success: true,
    profile: {
      handle: 'u',
      recent_posts: [
        {
          id: '9',
          url: 'https://x.com/u/status/9',
          text: 'A post',
          created_at: '2026-12-05T00:00:00Z',
        },
        // The vendor sends no date for some posts: that is a post with no date, never a failure.
        { id: '8', url: 'https://x.com/u/status/8', text: 'An older post', created_at: null },
      ],
    },
  },
  'serpent-substack-posts': {
    success: true,
    publication: 'someone',
    posts: [
      {
        id: 1,
        title: 'An essay',
        subtitle: 'About it',
        url: 'https://someone.substack.com/p/essay',
        published_at: '2026-12-04T00:00:00Z',
      },
    ],
    next_cursor: null,
  },
};
