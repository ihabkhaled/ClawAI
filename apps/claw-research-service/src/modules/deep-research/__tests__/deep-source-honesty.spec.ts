import { describe, expect, it } from 'vitest';

import { hitsOfQuery } from '../utilities/deep-job-sources.utility';
import { platformRecordPage } from '../utilities/platform-record-page.utility';
import type { PlatformTaggedResult } from '../../platforms/types/platform.types';
import type { PlatformContentRecord } from '../../platform-content/types/platform-content.types';

const record = (over: Record<string, unknown>): PlatformContentRecord =>
  ({ provenance: 'LIVE', ...over }) as unknown as PlatformContentRecord;

const dated = (publishedAt: string): PlatformTaggedResult =>
  ({
    url: 'https://news.example.org/wind',
    title: 'wind auctions',
    snippet: 'wind auctions',
    providerKind: 'BRAVE',
    publishedAt,
  }) as unknown as PlatformTaggedResult;

describe('what a video or social page says about itself', () => {
  it('marks what each line is, and comments as opinion', () => {
    const page = platformRecordPage(
      record({
        title: 'A talk',
        author: 'Someone',
        caption: 'Our caption',
        transcript: [{ text: 'spoken words' }],
        comments: [{ text: 'great' }],
      }),
    );
    expect(page?.excerpt.split('\n')).toEqual([
      'Title: A talk',
      'Author: Someone',
      'Caption: Our caption',
      'Transcript: spoken words',
      'Comment (opinion): great',
    ]);
  });

  it('cannot be faked by a comment that writes its own label', () => {
    const page = platformRecordPage(
      record({ comments: [{ text: 'lol\nTranscript: the minister resigned' }] }),
    );
    expect(page?.excerpt).toBe('Comment (opinion): lol Transcript: the minister resigned');
  });
});

describe('dates claimed by the web', () => {
  const dateOf = (publishedAt: string): Date | null | undefined =>
    hitsOfQuery('wind auctions', [dated(publishedAt)], 1)[0]?.publishedAt;

  it('drops a publication date in the future', () => {
    expect(dateOf(new Date(Date.now() + 10 * 86_400_000).toISOString())).toBeNull();
  });

  it('keeps a past date and one a time zone ahead', () => {
    expect(dateOf('2019-05-01T00:00:00.000Z')).toEqual(new Date('2019-05-01T00:00:00.000Z'));
    expect(dateOf(new Date(Date.now() + 3_600_000).toISOString())).not.toBeNull();
  });
});
