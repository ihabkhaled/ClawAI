import {
  COMMONS_CAPTION_TYPE,
  COMMONS_TIMED_MEDIA_PATTERN,
} from '../constants/platform-transcript.constants';
import { PlatformContentKind } from '../enums/platform-content-kind.enum';
import type {
  PlatformContentAdapter,
  PlatformContentContext,
  PlatformContentMatch,
} from '../types/platform-content.types';
import type { PlatformCaptionList } from '../types/platform-transcript.types';
import { isBlocked } from '../utilities/blocked.utility';
import { clampText, htmlToText, toIsoDate } from '../utilities/text.utility';
import { addTranscript } from '../utilities/transcript.utility';
import { bareHost, pathSegments } from '../utilities/url.utility';
import {
  asArray,
  asObject,
  buildRecord,
  decodeEntities,
  fetchJson,
  makeMatch,
  notFound,
  num,
  pick,
  richText,
  str,
} from './forum-shared.adapters';

const WIKIPEDIA = 'Wikipedia';
const COMMONS = 'Wikimedia Commons';
const BODY_CHARS = 8_000;
const MAX_TITLE = 255;
/** Language editions this adapter reads; every one matches the fixed `<2-3 letters>.wikipedia.org` pattern. */
export const WIKIPEDIA_LANGUAGES: readonly string[] = [
  'en',
  'ar',
  'de',
  'es',
  'fr',
  'it',
  'pt',
  'ru',
  'ja',
  'zh',
  'nl',
  'pl',
  'tr',
  'fa',
  'id',
  'ko',
  'he',
  'uk',
  'sv',
  'vi',
  'hi',
  'cs',
  'fi',
  'el',
  'hu',
  'ro',
  'da',
  'no',
  'th',
  'bn',
  'ur',
  'ca',
];
const LANGUAGE_SET: ReadonlySet<string> = new Set(WIKIPEDIA_LANGUAGES);
const OTHER_NAMESPACES = new Set([
  'special',
  'talk',
  'user',
  'user_talk',
  'file',
  'template',
  'category',
  'help',
  'wikipedia',
  'portal',
  'draft',
  'mediawiki',
  'module',
  'media',
]);

function matchWikipedia(url: URL): PlatformContentMatch | null {
  const host = url.hostname.toLowerCase().replace(/^m\./u, '');
  const lang = host.endsWith('.wikipedia.org') ? host.slice(0, -'.wikipedia.org'.length) : '';
  const [section, title, ...rest] = pathSegments(url);
  if (!LANGUAGE_SET.has(lang) || section !== 'wiki' || title === undefined || rest.length > 0) {
    return null;
  }
  try {
    const decoded = decodeURIComponent(title);
    const namespace = decoded.split(':')[0]?.toLowerCase().replaceAll(' ', '_') ?? '';
    if (decoded.length > MAX_TITLE || (decoded.includes(':') && OTHER_NAMESPACES.has(namespace))) {
      return null;
    }
    return makeMatch(
      WIKIPEDIA,
      PlatformContentKind.ARTICLE,
      `https://${lang}.wikipedia.org/wiki/${title}`,
      {
        lang,
        title: decoded,
      },
    );
  } catch {
    return null;
  }
}

async function fullExtract(
  ctx: PlatformContentContext,
  lang: string,
  title: string,
): Promise<string | undefined> {
  const url = `https://${lang}.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&redirects=1&format=json&formatversion=2&titles=${encodeURIComponent(title)}`;
  const result = await fetchJson(ctx, url);
  return isBlocked(result)
    ? undefined
    : str(pick(asArray(pick(result.data, 'query', 'pages'))[0], 'extract'));
}

export const wikipediaAdapter: PlatformContentAdapter = {
  id: 'forum-wikipedia',
  hosts: WIKIPEDIA_LANGUAGES.map((lang) => `${lang}.wikipedia.org`),
  capabilities: { transcript: false, comments: false },
  match: matchWikipedia,
  async read(match, ctx) {
    const { lang = 'en', title = '' } = match.params;
    const summary = await fetchJson(
      ctx,
      `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replaceAll(' ', '_'))}`,
    );
    if (isBlocked(summary)) {
      return summary;
    }
    const data = asObject(summary.data);
    if (data === null || str(data.title) === undefined) {
      return notFound(WIKIPEDIA);
    }
    const full = await fullExtract(ctx, lang, str(data.title) ?? title);
    const body = full ?? str(data.extract);
    const warnings = [
      ...(full === undefined ? ['Only the article summary could be read.'] : []),
      ...(str(data.type) === 'disambiguation'
        ? ['This is a disambiguation page, not one article.']
        : []),
    ];
    const description = str(data.description);
    return buildRecord(match, {
      title: str(data.title),
      caption:
        body === undefined
          ? undefined
          : clampText(`${description === undefined ? '' : `${description}\n`}${body}`, BODY_CHARS),
      publishedAt: toIsoDate(str(data.timestamp)),
      thumbnailUrl: str(pick(data, 'thumbnail', 'source')),
      warnings,
    });
  },
};

function matchCommons(url: URL): PlatformContentMatch | null {
  const [section, name, ...rest] = pathSegments(url);
  if (
    bareHost(url) !== 'commons.wikimedia.org' ||
    section !== 'wiki' ||
    name === undefined ||
    rest.length > 0
  ) {
    return null;
  }
  try {
    const decoded = decodeURIComponent(name);
    return /^File:.{1,240}$/u.test(decoded)
      ? makeMatch(
          COMMONS,
          PlatformContentKind.IMAGE,
          `https://commons.wikimedia.org/wiki/${name}`,
          { title: decoded },
        )
      : null;
  } catch {
    return null;
  }
}

function meta(info: unknown, key: string): string | undefined {
  const value = str(pick(info, 'extmetadata', key, 'value'));
  return value === undefined ? undefined : decodeEntities(htmlToText(value));
}

/** The `TimedText:` subtitles of a Commons video or recording, as the public API lists them. */
async function commonsCaptionTracks(
  ctx: PlatformContentContext,
  title: string,
): Promise<PlatformCaptionList> {
  const url = `https://commons.wikimedia.org/w/api.php?action=query&prop=videoinfo&viprop=timedtext&format=json&formatversion=2&titles=${encodeURIComponent(title)}`;
  const result = await fetchJson(ctx, url);
  if (isBlocked(result)) {
    return result;
  }
  const info = asArray(pick(asArray(pick(result.data, 'query', 'pages'))[0], 'videoinfo'))[0];
  return asArray(pick(info, 'timedtext')).flatMap((track) => {
    const src = str(pick(track, 'src'));
    return src === undefined || str(pick(track, 'type')) !== COMMONS_CAPTION_TYPE
      ? []
      : [{ url: src, language: str(pick(track, 'srclang')) }];
  });
}

export const wikimediaCommonsAdapter: PlatformContentAdapter = {
  id: 'forum-wikimedia-commons',
  hosts: ['commons.wikimedia.org'],
  capabilities: { transcript: true, comments: false },
  match: matchCommons,
  async read(match, ctx) {
    const url = `https://commons.wikimedia.org/w/api.php?action=query&prop=imageinfo&iiprop=url%7Csize%7Cmime%7Cextmetadata%7Ctimestamp%7Cuser&iiurlwidth=640&format=json&formatversion=2&titles=${encodeURIComponent(match.params.title ?? '')}`;
    const result = await fetchJson(ctx, url);
    if (isBlocked(result)) {
      return result;
    }
    const page = asObject(asArray(pick(result.data, 'query', 'pages'))[0]);
    const info = asArray(page?.imageinfo)[0];
    if (page === null || page.missing === true || info === undefined) {
      return notFound(COMMONS);
    }
    const license = meta(info, 'LicenseShortName');
    const description = str(pick(info, 'extmetadata', 'ImageDescription', 'value'));
    const size = [num(pick(info, 'width')), num(pick(info, 'height'))].every((n) => n !== undefined)
      ? `${num(pick(info, 'width'))}x${num(pick(info, 'height'))} ${str(pick(info, 'mime')) ?? ''}`.trim()
      : undefined;
    const record = buildRecord(match, {
      title: meta(info, 'ObjectName') ?? (str(page.title) ?? '').replace(/^File:/u, ''),
      caption: description === undefined ? undefined : richText(description, BODY_CHARS),
      author: meta(info, 'Artist') ?? str(pick(info, 'user')),
      publishedAt:
        toIsoDate(meta(info, 'DateTimeOriginal')) ?? toIsoDate(str(pick(info, 'timestamp'))),
      thumbnailUrl: str(pick(info, 'thumburl')),
      imageNotes: [size, license === undefined ? undefined : `License: ${license}`].filter(
        (n) => n !== undefined,
      ),
      warnings: [],
    });
    return COMMONS_TIMED_MEDIA_PATTERN.test(str(pick(info, 'mime')) ?? '')
      ? addTranscript(ctx, record, () => commonsCaptionTracks(ctx, match.params.title ?? ''))
      : record;
  },
};
