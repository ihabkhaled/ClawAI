import { PlatformContentBlockedReason } from '../enums/platform-content-blocked-reason.enum';
import { PlatformContentKind } from '../enums/platform-content-kind.enum';
import type { PlatformContentAdapter } from '../types/platform-content.types';
import { blocked } from '../utilities/blocked.utility';
import { toIsoDate } from '../utilities/text.utility';
import { bareHost, pathSegments } from '../utilities/url.utility';
import {
  FACEBOOK_CODE,
  FACEBOOK_GENERIC_TITLES,
  FACEBOOK_HOSTS,
  FACEBOOK_PAGE,
  FACEBOOK_RESERVED,
  FACEBOOK_SHORT_HOST,
  INSTAGRAM_CODE,
  INSTAGRAM_DESCRIPTION,
  INSTAGRAM_HOST,
  INSTAGRAM_KINDS,
  INSTAGRAM_USER,
  LINKEDIN_ACTIVITY,
  LINKEDIN_AUTHWALL,
  LINKEDIN_GENERIC_TITLE,
  LINKEDIN_HOST,
  LINKEDIN_SLUG,
  THREADS_CODE,
  THREADS_HOSTS,
  THREADS_USER,
  TWITCH_CHANNEL,
  TWITCH_CLIPS_HOST,
  TWITCH_HOSTS,
  TWITCH_RESERVED,
  TWITCH_SLUG,
} from './social-adapter.constants';
import type { SocialOgUrlMatch } from './social-adapter.types';
import { createSocialOgAdapter } from './social-og-adapter.factory';
import { withCounts } from './social-text.util';

const THREADS_BARE: readonly string[] = ['threads.net', 'threads.com'];
const AUTHOR_FROM_TITLE = /^(.{1,120}?)\s*\(@[\w.]+\)/u;
const LINKEDIN_AUTHOR = /^(.{1,120}?) on LinkedIn\b/u;
const TWITCH_SUFFIX = /\s*[-–|]\s*Twitch\s*$/iu;

function sameHostMatch(url: URL, bare: readonly string[]): string | null {
  const host = bareHost(url);
  return bare.includes(host) ? host : null;
}

function matchThreads(url: URL): SocialOgUrlMatch | null {
  const host = sameHostMatch(url, THREADS_BARE);
  const [first = '', second, third = ''] = pathSegments(url);
  if (host === null) {
    return null;
  }
  const isPost =
    THREADS_USER.test(first) &&
    second === 'post' &&
    THREADS_CODE.test(third) &&
    pathSegments(url).length === 3;
  const isProfile = THREADS_USER.test(first) && pathSegments(url).length === 1;
  const isShort =
    first === 't' && THREADS_CODE.test(second ?? '') && pathSegments(url).length === 2;
  if (!isPost && !isProfile && !isShort) {
    return null;
  }
  const path = `/${pathSegments(url).join('/')}`;
  const canonicalUrl = `https://www.${host}${path}`;
  return {
    canonicalUrl,
    kind: isProfile ? PlatformContentKind.ARTICLE : PlatformContentKind.POST,
    params: { fetchUrl: canonicalUrl, shape: isProfile ? 'profile' : 'post' },
  };
}

function matchInstagram(url: URL): SocialOgUrlMatch | null {
  if (bareHost(url) !== 'instagram.com') {
    return null;
  }
  const parts = pathSegments(url);
  const offset = parts.length === 3 && INSTAGRAM_USER.test(parts[0] ?? '') ? 1 : 0;
  const [type = '', code = ''] = parts.slice(offset);
  if (
    parts.length - offset !== 2 ||
    !INSTAGRAM_KINDS.includes(type) ||
    !INSTAGRAM_CODE.test(code)
  ) {
    return null;
  }
  const normalized = type === 'reels' ? 'reel' : type;
  const canonicalUrl = `https://${INSTAGRAM_HOST}/${normalized}/${code}/`;
  return {
    canonicalUrl,
    kind: normalized === 'p' ? PlatformContentKind.POST : PlatformContentKind.VIDEO,
    params: { fetchUrl: canonicalUrl },
  };
}

function facebookPath(url: URL): string | null {
  const parts = pathSegments(url);
  const [first = '', second = '', third = ''] = parts;
  if (first === 'reel' && parts.length === 2 && FACEBOOK_CODE.test(second)) {
    return `/reel/${second}`;
  }
  if (
    first === 'share' &&
    parts.length === 3 &&
    ['p', 'v', 'r'].includes(second) &&
    FACEBOOK_CODE.test(third)
  ) {
    return `/share/${second}/${third}`;
  }
  if (first === 'watch' && FACEBOOK_CODE.test(url.searchParams.get('v') ?? '')) {
    return `/watch/?v=${url.searchParams.get('v') ?? ''}`;
  }
  if (
    first === 'permalink.php' &&
    FACEBOOK_CODE.test(url.searchParams.get('story_fbid') ?? '') &&
    FACEBOOK_CODE.test(url.searchParams.get('id') ?? '')
  ) {
    return `/permalink.php?story_fbid=${url.searchParams.get('story_fbid') ?? ''}&id=${url.searchParams.get('id') ?? ''}`;
  }
  if (
    parts.length === 3 &&
    FACEBOOK_PAGE.test(first) &&
    (second === 'posts' || second === 'videos') &&
    FACEBOOK_CODE.test(third)
  ) {
    return `/${first}/${second}/${third}`;
  }
  const isPage =
    parts.length === 1 && FACEBOOK_PAGE.test(first) && !FACEBOOK_RESERVED.has(first.toLowerCase());
  return isPage ? `/${first}` : null;
}

function matchFacebook(url: URL): SocialOgUrlMatch | null {
  const host = bareHost(url);
  if (host === FACEBOOK_SHORT_HOST) {
    const [code = ''] = pathSegments(url);
    const canonicalUrl = `https://${FACEBOOK_SHORT_HOST}/${code}/`;
    return pathSegments(url).length === 1 && FACEBOOK_CODE.test(code)
      ? { canonicalUrl, kind: PlatformContentKind.VIDEO, params: { fetchUrl: canonicalUrl } }
      : null;
  }
  const path = host === 'facebook.com' ? facebookPath(url) : null;
  if (path === null) {
    return null;
  }
  const canonicalUrl = `https://www.facebook.com${path}`;
  const isVideo = /^\/(?:reel|watch|share\/[vr])\b|\/videos\//u.test(path);
  const isPage =
    pathSegments(new URL(canonicalUrl)).length === 1 &&
    !path.includes('?') &&
    !/^\/(?:reel|watch|permalink)/u.test(path);
  const kind = isVideo
    ? PlatformContentKind.VIDEO
    : isPage
      ? PlatformContentKind.ARTICLE
      : PlatformContentKind.POST;
  return { canonicalUrl, kind, params: { fetchUrl: canonicalUrl } };
}

function matchLinkedin(url: URL): SocialOgUrlMatch | null {
  if (bareHost(url) !== 'linkedin.com') {
    return null;
  }
  const parts = pathSegments(url);
  const [first = '', second = '', third = ''] = parts;
  const update =
    first === 'feed' &&
    second === 'update' &&
    LINKEDIN_ACTIVITY.test(decodeURIComponent(third)) &&
    parts.length === 3;
  const slugged =
    ['posts', 'pulse', 'company'].includes(first) &&
    LINKEDIN_SLUG.test(second) &&
    parts.length === 2;
  if (!update && !slugged) {
    return null;
  }
  const canonicalUrl = `https://${LINKEDIN_HOST}/${parts.join('/')}${first === 'company' ? '/' : ''}`;
  return {
    canonicalUrl,
    kind:
      first === 'pulse' || first === 'company'
        ? PlatformContentKind.ARTICLE
        : PlatformContentKind.POST,
    params: { fetchUrl: canonicalUrl },
  };
}

function matchTwitch(url: URL): SocialOgUrlMatch | null {
  const host = bareHost(url);
  const parts = pathSegments(url);
  const [first = '', second = '', third = ''] = parts;
  let canonicalUrl: string | null = null;
  if (host === TWITCH_CLIPS_HOST && parts.length === 1 && TWITCH_SLUG.test(first)) {
    canonicalUrl = `https://${TWITCH_CLIPS_HOST}/${first}`;
  } else if (host === 'twitch.tv') {
    if (first === 'videos' && parts.length === 2 && /^\d{4,15}$/u.test(second)) {
      canonicalUrl = `https://www.twitch.tv/videos/${second}`;
    } else if (
      parts.length === 3 &&
      TWITCH_CHANNEL.test(first) &&
      second === 'clip' &&
      TWITCH_SLUG.test(third)
    ) {
      canonicalUrl = `https://www.twitch.tv/${first}/clip/${third}`;
    } else if (
      parts.length === 1 &&
      TWITCH_CHANNEL.test(first) &&
      !TWITCH_RESERVED.has(first.toLowerCase())
    ) {
      canonicalUrl = `https://www.twitch.tv/${first}`;
    }
  }
  return canonicalUrl === null
    ? null
    : { canonicalUrl, kind: PlatformContentKind.VIDEO, params: { fetchUrl: canonicalUrl } };
}

/** Threads: the preview a signed-out visitor gets (name, counts or post snippet, image). */
export const THREADS_ADAPTER: PlatformContentAdapter = createSocialOgAdapter({
  id: 'social-threads',
  platform: 'Threads',
  hosts: THREADS_HOSTS,
  matchUrl: matchThreads,
  interpret: ({ og, match }) => {
    if (og.title === undefined && og.description === undefined) {
      return blocked(
        PlatformContentBlockedReason.LOGIN_WALL,
        'Threads shows no public preview for this link without a sign-in.',
      );
    }
    const author = AUTHOR_FROM_TITLE.exec(og.title ?? '')?.[1];
    return {
      title: og.title,
      caption: og.description,
      author,
      thumbnailUrl: og.image,
      warnings: [
        match.params['shape'] === 'profile'
          ? 'Threads shows only the profile summary; post bodies need login'
          : 'post body needs login: only the public preview snippet was read, not replies or the full thread',
      ],
    };
  },
});

/** Instagram: the caption snippet and counts in `og:description` of a public post or reel. */
export const INSTAGRAM_ADAPTER: PlatformContentAdapter = createSocialOgAdapter({
  id: 'social-instagram',
  platform: 'Instagram',
  hosts: [INSTAGRAM_HOST],
  matchUrl: matchInstagram,
  interpret: ({ og }) => {
    const generic = og.title === undefined || /^instagram$/iu.test(og.title.trim());
    if (og.description === undefined || generic) {
      return blocked(
        PlatformContentBlockedReason.LOGIN_WALL,
        'Instagram shows no public caption for this link without a sign-in.',
      );
    }
    const parsed = INSTAGRAM_DESCRIPTION.exec(og.description);
    const warnings = ['Instagram shows only a caption preview; comments and full media need login'];
    if (parsed === null) {
      return { title: og.title, caption: og.description, thumbnailUrl: og.image, warnings };
    }
    const [, likes, comments, author, date, caption] = parsed;
    return {
      title: og.title,
      caption: withCounts(caption, [`${likes ?? ''} likes`, `${comments ?? ''} comments`]),
      author,
      publishedAt: toIsoDate(date),
      thumbnailUrl: og.image,
      warnings,
    };
  },
});

/** Facebook: og tags only; the generic site title is a login wall, never content. */
export const FACEBOOK_ADAPTER: PlatformContentAdapter = createSocialOgAdapter({
  id: 'social-facebook',
  platform: 'Facebook',
  hosts: FACEBOOK_HOSTS,
  matchUrl: matchFacebook,
  interpret: ({ og }) => {
    const title = og.title?.trim().toLowerCase();
    if (title === undefined || FACEBOOK_GENERIC_TITLES.has(title)) {
      return blocked(
        PlatformContentBlockedReason.LOGIN_WALL,
        'Facebook shows only its generic sign-in page for this link, so nothing real could be read.',
      );
    }
    return {
      title: og.title,
      caption: og.description,
      thumbnailUrl: og.image,
      warnings: [
        'Facebook shows only a short public preview; the full post and comments need login',
      ],
    };
  },
});

/** LinkedIn: og tags of a public post, article or company page; an auth wall is a login wall. */
export const LINKEDIN_ADAPTER: PlatformContentAdapter = createSocialOgAdapter({
  id: 'social-linkedin',
  platform: 'LinkedIn',
  hosts: [LINKEDIN_HOST],
  matchUrl: matchLinkedin,
  interpret: ({ og }) => {
    const title = og.title ?? og.pageTitle;
    const walled =
      title === undefined ||
      LINKEDIN_GENERIC_TITLE.test(title) ||
      LINKEDIN_AUTHWALL.test(og.description ?? '');
    if (walled) {
      return blocked(
        PlatformContentBlockedReason.LOGIN_WALL,
        'LinkedIn asks for a sign-in to show this page.',
      );
    }
    return {
      title,
      caption: og.description,
      author: LINKEDIN_AUTHOR.exec(title)?.[1],
      publishedAt: toIsoDate(og.publishedTime),
      thumbnailUrl: og.image,
      warnings: ['LinkedIn shows only a public preview; comments and the full post need login'],
    };
  },
});

/** Twitch: a script-built page; only the og preview is public. Nothing there is a js-only result. */
export const TWITCH_ADAPTER: PlatformContentAdapter = createSocialOgAdapter({
  id: 'social-twitch',
  platform: 'Twitch',
  hosts: TWITCH_HOSTS,
  matchUrl: matchTwitch,
  interpret: ({ og }) => {
    const title = og.title?.trim();
    if (title === undefined || /^twitch$/iu.test(title)) {
      return blocked(
        PlatformContentBlockedReason.JS_ONLY,
        'Twitch builds this page with scripts and gives no readable preview.',
      );
    }
    const author = TWITCH_SUFFIX.test(title) ? title.replace(TWITCH_SUFFIX, '') : undefined;
    return {
      title,
      caption: og.description,
      author,
      thumbnailUrl: og.image,
      warnings: [
        'Twitch pages load by script: only the title, description and image preview were read',
      ],
    };
  },
});
