import { PlatformContentBlockedReason } from '../enums/platform-content-blocked-reason.enum';
import { PlatformContentKind } from '../enums/platform-content-kind.enum';
import type {
  PlatformContentAdapter,
  PlatformContentContext,
  PlatformContentMatch,
  PlatformContentReadResult,
} from '../types/platform-content.types';
import { blocked } from '../utilities/blocked.utility';
import { asArray, asRecord, asString, fetchBlogJson, isBlockedValue } from './blog-fetch.util';
import { isApex, segments } from './blog-host.util';
import { blogRecord } from './blog-record.util';
import {
  COUNTRY,
  EPISODE_ID,
  LOOKUP_HOST,
  MAX_EPISODES_LOOKED_AT,
  pick,
  SHOW_ID,
} from './blog-apple-podcasts.util';

export class ApplePodcastsAdapter implements PlatformContentAdapter {
  readonly id = 'blog-apple-podcasts';
  readonly hosts: readonly string[] = [LOOKUP_HOST];
  readonly capabilities = { transcript: false, comments: false };
  match(url: URL): PlatformContentMatch | null {
    const [country = '', lead, , idPart, extra] = segments(url);
    const show = idPart === undefined ? undefined : SHOW_ID.exec(idPart)?.[1];
    const episode = url.searchParams.get('i');
    if (
      !isApex(url, 'podcasts.apple.com') ||
      !COUNTRY.test(country) ||
      lead !== 'podcast' ||
      show === undefined ||
      extra !== undefined
    ) {
      return null;
    }
    if (episode !== null && !EPISODE_ID.test(episode)) {
      return null;
    }
    return {
      platform: 'Apple Podcasts',
      canonicalUrl: `https://podcasts.apple.com/${country}/podcast/id${show}${episode === null ? '' : `?i=${episode}`}`,
      kind: PlatformContentKind.AUDIO,
      params: { country, show, ...(episode === null ? {} : { episode }) },
    };
  }
  async read(
    match: PlatformContentMatch,
    ctx: PlatformContentContext,
  ): Promise<PlatformContentReadResult> {
    const { country = 'us', show = '', episode } = match.params;
    const entity =
      episode === undefined ? 'podcast' : `podcastEpisode&limit=${MAX_EPISODES_LOOKED_AT}`;
    const data = await fetchBlogJson(
      ctx,
      `https://${LOOKUP_HOST}/lookup?id=${show}&country=${country}&entity=${entity}`,
      'Apple Podcasts',
    );
    if (isBlockedValue(data)) {
      return data;
    }
    const results = asArray(asRecord(data)?.['results']).map(asRecord);
    const showRow = results.find((row) => row?.['kind'] === 'podcast');
    if (showRow === undefined) {
      return blocked(
        PlatformContentBlockedReason.NOT_FOUND,
        'Apple Podcasts has no public show at this link.',
      );
    }
    const episodeRow =
      episode === undefined ? undefined : results.find((row) => pick(row?.['trackId']) === episode);
    if (episodeRow !== undefined) {
      const minutes = Math.round((Number(episodeRow['trackTimeMillis']) || 0) / 60_000);
      return blogRecord(match, {
        title: asString(episodeRow['trackName']),
        text: [
          asString(episodeRow['description']) ?? asString(episodeRow['shortDescription']),
          minutes > 0 ? `Length: ${minutes} min` : undefined,
          `Show: ${asString(episodeRow['collectionName']) ?? ''}`.trim(),
        ]
          .filter((part): part is string => part !== undefined && part !== 'Show:')
          .join('\n'),
        author: asString(episodeRow['collectionName']),
        publishedAt: asString(episodeRow['releaseDate']),
        thumbnailUrl: asString(episodeRow['artworkUrl600']),
      });
    }
    const genre = asString(showRow['primaryGenreName']);
    const count = pick(showRow['trackCount']);
    return blogRecord(match, {
      title: asString(showRow['collectionName']),
      text: [
        genre === undefined ? undefined : `Genre: ${genre}`,
        count === undefined ? undefined : `Episodes listed: ${count}`,
      ]
        .filter((part): part is string => part !== undefined)
        .join('\n'),
      author: asString(showRow['artistName']),
      publishedAt: asString(showRow['releaseDate']),
      thumbnailUrl: asString(showRow['artworkUrl600']),
      warnings: [
        episode === undefined
          ? 'show-level data only - Apple lookup gives no show description or episode text'
          : 'episode not found in the first 200 episodes - show-level data only',
      ],
    });
  }
}
