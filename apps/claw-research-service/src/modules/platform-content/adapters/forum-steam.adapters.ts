import { PlatformContentKind } from '../enums/platform-content-kind.enum';
import type { PlatformContentAdapter, PlatformContentMatch } from '../types/platform-content.types';
import { isBlocked } from '../utilities/blocked.utility';
import { clampText, toIsoDate } from '../utilities/text.utility';
import { bareHost, pathSegments } from '../utilities/url.utility';
import {
  asArray,
  asObject,
  buildRecord,
  collectBounded,
  fetchJson,
  isDigits,
  isoFromUnix,
  makeComment,
  makeMatch,
  notFound,
  pick,
  richText,
  str,
} from './forum-shared.adapters';

const PLATFORM = 'Steam';
const STORE_API = 'https://store.steampowered.com/api/appdetails';
const NEWS_API = 'https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/';
const NEWS_COUNT = 5;
const NEWS_CHARS = 500;
const BODY_CHARS = 3_000;

function matchSteam(url: URL): PlatformContentMatch | null {
  const [section, id] = pathSegments(url);
  const valid = bareHost(url) === 'store.steampowered.com' && section === 'app' && isDigits(id, 9);
  return valid
    ? makeMatch(PLATFORM, PlatformContentKind.ARTICLE, `https://store.steampowered.com/app/${id}`, {
        id,
      })
    : null;
}

function names(value: unknown): string[] {
  return asArray(value).filter((name): name is string => typeof name === 'string');
}

export const steamAdapter: PlatformContentAdapter = {
  id: 'forum-steam',
  hosts: ['store.steampowered.com', 'api.steampowered.com'],
  capabilities: { transcript: false, comments: true },
  match: matchSteam,
  async read(match, ctx) {
    const id = match.params.id ?? '';
    const details = await fetchJson(ctx, `${STORE_API}?appids=${id}&l=english`);
    if (isBlocked(details)) {
      return details;
    }
    const entry = asObject(pick(details.data, id));
    const data = asObject(entry?.data);
    if (entry?.success !== true || data === null) {
      return notFound(PLATFORM);
    }
    const news = await fetchJson(
      ctx,
      `${NEWS_API}?appid=${id}&count=${NEWS_COUNT}&maxlength=${NEWS_CHARS}&format=json`,
    );
    const comments = isBlocked(news)
      ? []
      : collectBounded(asArray(pick(news.data, 'appnews', 'newsitems')), (item) =>
          makeComment(
            `${str(pick(item, 'title')) ?? ''}: ${richText(str(pick(item, 'contents')) ?? '', NEWS_CHARS)}`,
            str(pick(item, 'author')) ?? str(pick(item, 'feedlabel')),
            isoFromUnix(pick(item, 'date')),
          ),
        );
    const price = str(pick(data, 'price_overview', 'final_formatted'));
    const priceLine = price === undefined ? '' : `Price: ${price}.`;
    const facts = [
      `Developers: ${names(data.developers).join(', ') || 'n/a'}; publishers: ${names(data.publishers).join(', ') || 'n/a'}.`,
      `Genres: ${
        asArray(data.genres)
          .map((genre) => str(pick(genre, 'description')))
          .filter((g) => g !== undefined)
          .join(', ') || 'n/a'
      }.`,
      data.is_free === true ? 'Free to play.' : priceLine,
    ];
    const release = asObject(data.release_date);
    return buildRecord(match, {
      title: str(data.name),
      caption: clampText(
        [
          str(data.short_description) ?? '',
          richText(str(data.about_the_game) ?? '', BODY_CHARS),
          ...facts,
        ]
          .filter((part) => part.length > 0)
          .join('\n'),
        BODY_CHARS * 2,
      ),
      author: names(data.developers)[0],
      publishedAt: release?.coming_soon === true ? undefined : toIsoDate(str(release?.date)),
      thumbnailUrl: str(data.header_image),
      comments,
      warnings: [
        ...(comments.length > 0
          ? ["The comments are the game's latest Steam news posts, not player reviews."]
          : []),
        ...(isBlocked(news) ? ['The news posts could not be read.'] : []),
      ],
    });
  },
};
