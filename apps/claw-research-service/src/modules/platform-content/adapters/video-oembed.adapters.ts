import { PlatformContentKind } from '../enums/platform-content-kind.enum';
import type { PlatformContentAdapter } from '../types/platform-content.types';
import {
  matchDailymotion,
  matchFlickr,
  matchGiphy,
  matchPinterest,
  matchSoundcloud,
  matchSpotify,
  matchTiktok,
  matchTumblr,
  matchVimeo,
  matchX,
  matchYoutube,
} from '../utilities/oembed-match.utility';
import { createOembedAdapter } from './oembed-adapter.factory';
import { DAILYMOTION_CAPTIONS, VIMEO_CAPTIONS } from './video-captions.util';

const q = encodeURIComponent;

/**
 * Documented public oEmbed endpoints, fixed hosts only (probe 2026-12-06: YouTube, Vimeo, X, Pinterest,
 * SoundCloud, Flickr, Spotify give title + author + thumbnail; TikTok only html + thumbnail; Dailymotion
 * needs a real public video id). Tumblr's endpoint is documented but was not probed.
 * Vimeo and Dailymotion also publish captions, which are read as the transcript (ADR-288).
 */
export const VIDEO_OEMBED_ADAPTERS: readonly PlatformContentAdapter[] = [
  createOembedAdapter({
    id: 'oembed-youtube',
    platform: 'YouTube',
    kind: PlatformContentKind.VIDEO,
    host: 'www.youtube.com',
    matchUrl: matchYoutube,
    endpoint: (url) => `https://www.youtube.com/oembed?url=${q(url)}&format=json`,
  }),
  createOembedAdapter({
    id: 'oembed-vimeo',
    platform: 'Vimeo',
    kind: PlatformContentKind.VIDEO,
    host: 'vimeo.com',
    matchUrl: matchVimeo,
    endpoint: (url) => `https://vimeo.com/api/oembed.json?url=${q(url)}`,
    captions: VIMEO_CAPTIONS,
  }),
  createOembedAdapter({
    id: 'oembed-dailymotion',
    platform: 'Dailymotion',
    kind: PlatformContentKind.VIDEO,
    host: 'www.dailymotion.com',
    matchUrl: matchDailymotion,
    endpoint: (url) => `https://www.dailymotion.com/services/oembed?url=${q(url)}&format=json`,
    captions: DAILYMOTION_CAPTIONS,
  }),
  createOembedAdapter({
    id: 'oembed-tiktok',
    platform: 'TikTok',
    kind: PlatformContentKind.VIDEO,
    host: 'www.tiktok.com',
    matchUrl: matchTiktok,
    endpoint: (url) => `https://www.tiktok.com/oembed?url=${q(url)}`,
  }),
  createOembedAdapter({
    id: 'oembed-pinterest',
    platform: 'Pinterest',
    kind: PlatformContentKind.IMAGE,
    host: 'www.pinterest.com',
    matchUrl: matchPinterest,
    endpoint: (url) => `https://www.pinterest.com/oembed.json?url=${q(url)}`,
  }),
  createOembedAdapter({
    id: 'oembed-soundcloud',
    platform: 'SoundCloud',
    kind: PlatformContentKind.AUDIO,
    host: 'soundcloud.com',
    matchUrl: matchSoundcloud,
    endpoint: (url) => `https://soundcloud.com/oembed?format=json&url=${q(url)}`,
  }),
  createOembedAdapter({
    id: 'oembed-spotify',
    platform: 'Spotify',
    kind: PlatformContentKind.AUDIO,
    host: 'open.spotify.com',
    matchUrl: matchSpotify,
    endpoint: (url) => `https://open.spotify.com/oembed?url=${q(url)}`,
  }),
  createOembedAdapter({
    id: 'oembed-flickr',
    platform: 'Flickr',
    kind: PlatformContentKind.IMAGE,
    host: 'www.flickr.com',
    matchUrl: matchFlickr,
    endpoint: (url) => `https://www.flickr.com/services/oembed/?format=json&url=${q(url)}`,
  }),
  createOembedAdapter({
    id: 'oembed-giphy',
    platform: 'Giphy',
    kind: PlatformContentKind.IMAGE,
    host: 'giphy.com',
    matchUrl: matchGiphy,
    endpoint: (url) => `https://giphy.com/services/oembed?url=${q(url)}`,
  }),
  createOembedAdapter({
    id: 'oembed-x',
    platform: 'X',
    kind: PlatformContentKind.POST,
    host: 'publish.x.com',
    matchUrl: matchX,
    endpoint: (url) => `https://publish.x.com/oembed?url=${q(url)}&omit_script=true`,
    tweet: true,
  }),
  createOembedAdapter({
    id: 'oembed-tumblr',
    platform: 'Tumblr',
    kind: PlatformContentKind.POST,
    host: 'www.tumblr.com',
    matchUrl: matchTumblr,
    endpoint: (url) => `https://www.tumblr.com/oembed/1.0?url=${q(url)}`,
  }),
];
