import { bareHost, hostIs, pathSegments } from './url.utility';

/** What a pure matcher found: the canonical URL the oEmbed endpoint is asked about. */
export type OembedUrlMatch = { canonicalUrl: string; params: Record<string, string> };

const YOUTUBE_ID = /^[\w-]{11}$/u;
const DIGITS = /^\d{1,20}$/u;
const DAILYMOTION_ID = /^[a-z0-9]{3,20}$/iu;
const SPOTIFY_ID = /^[A-Za-z0-9]{22}$/u;
const SPOTIFY_TYPES: ReadonlySet<string> = new Set([
  'track',
  'album',
  'playlist',
  'episode',
  'show',
  'artist',
]);
const SLUG = /^[\w.~-]{1,200}$/u;
const TIKTOK_USER = /^@[\w.]{1,40}$/u;
const X_USER = /^[A-Za-z0-9_]{1,15}$/u;
const TUMBLR_BLOG = /^[a-z0-9-]{1,64}$/iu;
const SOUNDCLOUD_RESERVED: ReadonlySet<string> = new Set([
  'discover',
  'you',
  'upload',
  'pages',
  'stream',
  'search',
  'settings',
  'charts',
  'people',
  'terms-of-use',
  'messages',
  'notifications',
  'jobs',
  'imprint',
]);

export function matchYoutube(url: URL): OembedUrlMatch | null {
  const parts = pathSegments(url);
  let id: string | undefined;
  if (bareHost(url) === 'youtu.be') {
    id = parts[0];
  } else if (hostIs(url, 'youtube.com', 'youtube-nocookie.com')) {
    if (parts[0] === 'watch') {
      id = url.searchParams.get('v') ?? undefined;
    } else if (['shorts', 'live', 'embed', 'v'].includes(parts[0] ?? '')) {
      id = parts[1];
    }
  }
  return id === undefined || !YOUTUBE_ID.test(id)
    ? null
    : { canonicalUrl: `https://www.youtube.com/watch?v=${id}`, params: { id } };
}

export function matchVimeo(url: URL): OembedUrlMatch | null {
  const host = bareHost(url);
  const parts = pathSegments(url);
  let id: string | undefined;
  if (host === 'player.vimeo.com' && parts[0] === 'video') {
    id = parts[1];
  } else if (host === 'vimeo.com') {
    id = parts.find((part) => DIGITS.test(part));
  }
  return id === undefined || !DIGITS.test(id)
    ? null
    : { canonicalUrl: `https://vimeo.com/${id}`, params: { id } };
}

export function matchDailymotion(url: URL): OembedUrlMatch | null {
  const parts = pathSegments(url);
  let id: string | undefined;
  if (bareHost(url) === 'dai.ly') {
    id = parts[0];
  } else if (hostIs(url, 'dailymotion.com') && parts[0] === 'video') {
    id = parts[1];
  }
  return id === undefined || !DAILYMOTION_ID.test(id)
    ? null
    : { canonicalUrl: `https://www.dailymotion.com/video/${id}`, params: { id } };
}

export function matchTiktok(url: URL): OembedUrlMatch | null {
  const [user, kind, id] = pathSegments(url);
  if (!hostIs(url, 'tiktok.com') || user === undefined || !TIKTOK_USER.test(user)) {
    return null;
  }
  if (kind !== 'video' || id === undefined || !DIGITS.test(id)) {
    return null;
  }
  return { canonicalUrl: `https://www.tiktok.com/${user}/video/${id}`, params: { id, user } };
}

export function matchPinterest(url: URL): OembedUrlMatch | null {
  const [kind, id] = pathSegments(url);
  return bareHost(url) !== 'pinterest.com' || kind !== 'pin' || id === undefined || !DIGITS.test(id)
    ? null
    : { canonicalUrl: `https://www.pinterest.com/pin/${id}/`, params: { id } };
}

export function matchSoundcloud(url: URL): OembedUrlMatch | null {
  const parts = pathSegments(url);
  if (bareHost(url) !== 'soundcloud.com' || parts.length < 2 || parts.length > 3) {
    return null;
  }
  const [owner] = parts;
  if (owner === undefined || SOUNDCLOUD_RESERVED.has(owner.toLowerCase())) {
    return null;
  }
  if (!parts.every((part) => SLUG.test(part)) || (parts.length === 3 && parts[1] !== 'sets')) {
    return null;
  }
  return { canonicalUrl: `https://soundcloud.com/${parts.join('/')}`, params: { owner } };
}

export function matchSpotify(url: URL): OembedUrlMatch | null {
  if (bareHost(url) !== 'open.spotify.com') {
    return null;
  }
  const parts = pathSegments(url);
  const rest = parts[0]?.startsWith('intl-') === true ? parts.slice(1) : parts;
  const [type, id] = rest;
  return type === undefined || id === undefined || !SPOTIFY_TYPES.has(type) || !SPOTIFY_ID.test(id)
    ? null
    : { canonicalUrl: `https://open.spotify.com/${type}/${id}`, params: { id, type } };
}

export function matchFlickr(url: URL): OembedUrlMatch | null {
  const [kind, owner, id] = pathSegments(url);
  const known = bareHost(url) === 'flickr.com' && kind === 'photos';
  return !known || owner === undefined || id === undefined || !SLUG.test(owner) || !DIGITS.test(id)
    ? null
    : { canonicalUrl: `https://www.flickr.com/photos/${owner}/${id}/`, params: { id, owner } };
}

export function matchGiphy(url: URL): OembedUrlMatch | null {
  const [kind, slug] = pathSegments(url);
  const known = bareHost(url) === 'giphy.com' && ['gifs', 'stickers', 'clips'].includes(kind ?? '');
  return !known || slug === undefined || !SLUG.test(slug)
    ? null
    : { canonicalUrl: `https://giphy.com/${kind ?? 'gifs'}/${slug}`, params: { slug } };
}

export function matchX(url: URL): OembedUrlMatch | null {
  const [user, kind, id] = pathSegments(url);
  const known = hostIs(url, 'twitter.com', 'x.com');
  if (!known || user === undefined || !X_USER.test(user) || kind !== 'status') {
    return null;
  }
  if (id === undefined || !DIGITS.test(id)) {
    return null;
  }
  return { canonicalUrl: `https://twitter.com/${user}/status/${id}`, params: { id, user } };
}

export function matchTumblr(url: URL): OembedUrlMatch | null {
  if (!hostIs(url, 'tumblr.com')) {
    return null;
  }
  const parts = pathSegments(url);
  const host = bareHost(url);
  let blog: string | undefined;
  let id: string | undefined;
  if (host === 'tumblr.com') {
    [blog, id] = parts;
  } else if (parts[0] === 'post') {
    blog = host.slice(0, -'.tumblr.com'.length);
    id = parts[1];
  }
  return blog === undefined || id === undefined || !TUMBLR_BLOG.test(blog) || !DIGITS.test(id)
    ? null
    : { canonicalUrl: `https://${blog}.tumblr.com/post/${id}`, params: { blog, id } };
}
