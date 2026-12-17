// M3, API readers: WordPress REST, Discourse JSON, ActivityPub servers (Mastodon family), Lemmy, PeerTube and the
// AT Protocol. Each one asks a public, keyless endpoint a question and counts the text that comes back.
import { decodeEntities } from '../lib/extract.mjs';

const SEARCH_WORD = 'news';
const NODEINFO_SOFTWARE = {
  mastodon: 'activitypub',
  pleroma: 'activitypub',
  akkoma: 'activitypub',
  misskey: 'activitypub',
  pixelfed: 'activitypub',
  gotosocial: 'activitypub',
  friendica: 'activitypub',
  hubzilla: 'activitypub',
  lemmy: 'lemmy',
  peertube: 'peertube',
  discourse: 'discourse',
  wordpress: 'wordpress',
};

const plain = (value) =>
  typeof value === 'string'
    ? decodeEntities(value.replace(/<[^>]*>/gu, ' '))
        .replace(/\s+/gu, ' ')
        .trim()
    : '';

/**
 * One JSON call that yields a list of texts. `roles` says which of the three URLs this call can prove:
 * home = a listing with at least minTextChars in total, article = one item with at least `articleMin`, search = a result list.
 */
async function readList(ctx, { route, kind, url, roles, articleMin, pull, found = 'protocol' }) {
  const answer = await ctx.json(url);
  const items = answer.data === null ? [] : pull(answer.data).filter((text) => text !== '');
  const total = items.reduce((sum, text) => sum + text.length, 0);
  const longest = items.reduce((best, text) => Math.max(best, text.length), 0);
  const reads = [];
  if (roles.includes('home') && total >= ctx.options.minTextChars) {
    reads.push('home');
  }
  if (roles.includes('article') && longest >= articleMin) {
    reads.push('article');
  }
  if (roles.includes('search') && kind === 'search' && total >= ctx.options.minTextChars) {
    reads.push('search');
  }
  const ok = answer.data !== null;
  ctx.addRow({
    method: 'M3',
    route,
    kind,
    url,
    page: answer.page,
    reads,
    cls: 'API',
    evidence: items.length > 0,
    found,
    textChars: total,
    extra: ok
      ? {
          outcome: reads.length > 0 ? 'READ' : 'THIN',
          reason: reads.length > 0 ? null : items.length === 0 ? 'empty_answer' : 'too_little_text',
          fields: { items: items.length },
        }
      : {},
  });
  return reads.length > 0 || items.length > 0;
}

export async function runWordPress(ctx) {
  const fields = '_fields=link,title,excerpt,content';
  const first = await readList(ctx, {
    route: 'wp-rest',
    kind: 'listing',
    url: ctx.url(`/wp-json/wp/v2/posts?per_page=3&${fields}`),
    roles: ['home', 'article'],
    articleMin: ctx.options.minTextChars,
    pull: (data) =>
      Array.isArray(data)
        ? data.map((post) => plain(post?.content?.rendered) || plain(post?.excerpt?.rendered))
        : [],
  });
  if (!first) {
    return false;
  }
  await readList(ctx, {
    route: 'wp-rest',
    kind: 'search',
    url: ctx.url(`/wp-json/wp/v2/posts?search=${SEARCH_WORD}&per_page=3&${fields}`),
    roles: ['search'],
    articleMin: 0,
    pull: (data) =>
      Array.isArray(data)
        ? data.map((post) => plain(post?.content?.rendered) || plain(post?.excerpt?.rendered))
        : [],
  });
  return true;
}

export async function runDiscourse(ctx) {
  const latest = await ctx.json(ctx.url('/latest.json'));
  const topics = latest.data?.topic_list?.topics;
  if (!Array.isArray(topics) || topics.length === 0) {
    ctx.addRow({
      method: 'M3',
      route: 'discourse',
      kind: 'listing',
      url: ctx.url('/latest.json'),
      page: latest.page,
      found: 'hint',
      extra: latest.data === null ? {} : { outcome: 'THIN', reason: 'not_discourse' },
    });
    return false;
  }
  const titles = topics.map((topic) => plain(topic.fancy_title ?? topic.title));
  const total = titles.reduce((sum, title) => sum + title.length, 0);
  ctx.addRow({
    method: 'M3',
    route: 'discourse',
    kind: 'listing',
    url: ctx.url('/latest.json'),
    page: latest.page,
    reads: total >= ctx.options.minTextChars ? ['home'] : [],
    cls: 'API',
    evidence: true,
    found: 'hint',
    textChars: total,
    extra: {
      outcome: total >= ctx.options.minTextChars ? 'READ' : 'THIN',
      reason: total >= ctx.options.minTextChars ? null : 'too_little_text',
      fields: { items: topics.length },
    },
  });
  const topic = topics.find((entry) => Number.isInteger(entry.id));
  if (topic !== undefined) {
    await readList(ctx, {
      route: 'discourse',
      kind: 'topic',
      url: ctx.url(`/t/${topic.id}.json`),
      roles: ['article'],
      articleMin: ctx.options.minTextChars,
      pull: (data) =>
        Array.isArray(data?.post_stream?.posts)
          ? data.post_stream.posts.map((post) => plain(post.cooked))
          : [],
    });
  }
  await readList(ctx, {
    route: 'discourse',
    kind: 'search',
    url: ctx.url(`/search.json?q=${SEARCH_WORD}`),
    roles: ['search'],
    articleMin: 0,
    pull: (data) => (Array.isArray(data?.posts) ? data.posts.map((post) => plain(post.blurb)) : []),
  });
  return true;
}

async function readNodeinfo(ctx) {
  const wellKnown = await ctx.json(ctx.url('/.well-known/nodeinfo'));
  const link = Array.isArray(wellKnown.data?.links)
    ? wellKnown.data.links.find((entry) => typeof entry?.href === 'string')
    : undefined;
  if (link === undefined) {
    ctx.addRow({
      method: 'M3',
      route: 'nodeinfo',
      kind: 'nodeinfo',
      url: ctx.url('/.well-known/nodeinfo'),
      page: wellKnown.page,
      found: 'protocol',
      extra: wellKnown.data === null ? {} : { outcome: 'THIN', reason: 'no_nodeinfo' },
    });
    return null;
  }
  const info = await ctx.json(new URL(link.href, ctx.base).toString());
  const software =
    typeof info.data?.software?.name === 'string' ? info.data.software.name.toLowerCase() : null;
  ctx.addRow({
    method: 'M3',
    route: 'activitypub',
    kind: 'nodeinfo',
    url: link.href,
    page: info.page,
    evidence: software !== null,
    found: 'protocol',
    textChars: 0,
    extra: {
      outcome: software === null ? 'THIN' : 'READ',
      reason: software === null ? 'no_software_name' : null,
      fields: { software: software ?? undefined },
    },
  });
  return software;
}

async function runFediverse(ctx) {
  const statuses = (data) =>
    Array.isArray(data) ? data.map((status) => plain(status?.content)) : [];
  const home = await readList(ctx, {
    route: 'activitypub',
    kind: 'listing',
    url: ctx.url('/api/v1/timelines/public?local=true&limit=5'),
    roles: ['home', 'article'],
    articleMin: ctx.options.postMinTextChars,
    pull: statuses,
  });
  await readList(ctx, {
    route: 'activitypub',
    kind: 'search',
    url: ctx.url(`/api/v1/timelines/tag/${SEARCH_WORD}?limit=5`),
    roles: ['search'],
    articleMin: 0,
    pull: statuses,
  });
  return home;
}

async function runLemmy(ctx) {
  const posts = (data) =>
    Array.isArray(data?.posts)
      ? data.posts.map((entry) => `${plain(entry?.post?.name)} ${plain(entry?.post?.body)}`.trim())
      : [];
  const home = await readList(ctx, {
    route: 'lemmy',
    kind: 'listing',
    url: ctx.url('/api/v3/post/list?limit=5&sort=New'),
    roles: ['home', 'article'],
    articleMin: ctx.options.postMinTextChars,
    pull: posts,
  });
  await readList(ctx, {
    route: 'lemmy',
    kind: 'search',
    url: ctx.url(`/api/v3/search?q=${SEARCH_WORD}&type_=Posts&limit=5`),
    roles: ['search'],
    articleMin: 0,
    pull: posts,
  });
  return home;
}

async function runPeerTube(ctx) {
  const videos = (data) =>
    Array.isArray(data?.data)
      ? data.data.map((video) => `${plain(video?.name)} ${plain(video?.description)}`.trim())
      : [];
  const home = await readList(ctx, {
    route: 'peertube',
    kind: 'listing',
    url: ctx.url('/api/v1/videos?count=5&sort=-publishedAt'),
    roles: ['home', 'article'],
    articleMin: ctx.options.postMinTextChars,
    pull: videos,
  });
  await readList(ctx, {
    route: 'peertube',
    kind: 'search',
    url: ctx.url(`/api/v1/search/videos?search=${SEARCH_WORD}&count=5`),
    roles: ['search'],
    articleMin: 0,
    pull: videos,
  });
  return home;
}

/** Asks the server what software it runs, then reads it through that software's public API. */
export async function runFederation(ctx) {
  const software = await readNodeinfo(ctx);
  const family = software === null ? undefined : NODEINFO_SOFTWARE[software];
  if (family === 'activitypub') {
    return runFediverse(ctx);
  }
  if (family === 'lemmy') {
    return runLemmy(ctx);
  }
  if (family === 'peertube') {
    return runPeerTube(ctx);
  }
  return false;
}

/** Bluesky through its public AppView host. Only for a site that lists the `atproto` protocol or is bsky.app. */
export async function runAtProtocol(ctx) {
  const host = ctx.options.atprotoApi ?? 'https://public.api.bsky.app/xrpc';
  const feed = (data) =>
    Array.isArray(data?.feed)
      ? data.feed.map((entry) => plain(entry?.post?.record?.text))
      : Array.isArray(data?.posts)
        ? data.posts.map((post) => plain(post?.record?.text))
        : [];
  await readList(ctx, {
    route: 'atproto',
    kind: 'listing',
    url: `${host}/app.bsky.feed.getAuthorFeed?actor=bsky.app&limit=5`,
    roles: ['home', 'article'],
    articleMin: ctx.options.postMinTextChars,
    pull: feed,
  });
  await readList(ctx, {
    route: 'atproto',
    kind: 'search',
    url: `${host}/app.bsky.feed.searchPosts?q=${SEARCH_WORD}&limit=5`,
    roles: ['search'],
    articleMin: 0,
    pull: feed,
  });
}
