import { PLATFORM_READ_MODE_OF } from '../constants/vendor-read.constants';
import { VENDOR_TRY_SAMPLES } from '../constants/vendor-try-samples.constants';
import { PlatformReadKind, PlatformReadMode } from '../enums/platform-read-kind.enum';
import { PLATFORM_READ_TEMPLATE_SEEDS } from '../templates/platform-read-templates';
import { redditPostParts } from '../utilities/reddit-post-link.utility';
import { trySampleFor } from '../utilities/try-sample.utility';
import { toVendorRow } from '../utilities/vendor-row.utility';

const templateRows = PLATFORM_READ_TEMPLATE_SEEDS.map((template) => ({
  template,
  row: toVendorRow({
    id: template.slug,
    name: template.label,
    kind: template.kind,
    publicConfig: template.config.publicConfig,
    costMicroUsdPerCall: template.costMicroUsdPerCall,
  }),
}));

describe('the safe sample of a Try (one per kind of read)', () => {
  it('has a sample for every kind of read, and the default passes the row checks of every seeded template', () => {
    for (const what of Object.values(PlatformReadKind)) {
      expect(VENDOR_TRY_SAMPLES.get(what)?.length).toBeGreaterThan(0);
    }
    expect(templateRows.length).toBeGreaterThan(10);
    for (const { template, row } of templateRows) {
      expect(row, template.slug).not.toBeNull();
      const sample = trySampleFor(row!.what, row!.platform, undefined);
      expect(sample, template.slug).not.toBeNull();
    }
  });

  it('gives a link read a public link on its own platform, and a Reddit post the shape the job path needs', () => {
    for (const { row } of templateRows) {
      if (PLATFORM_READ_MODE_OF[row!.what as PlatformReadKind] !== PlatformReadMode.LINK) {
        continue;
      }
      const sample = trySampleFor(row!.what, row!.platform, undefined)!;
      expect(sample.input.startsWith('https://')).toBe(true);
    }
    const post = trySampleFor(PlatformReadKind.REDDIT_POST, 'REDDIT' as never, undefined)!;
    expect(redditPostParts(post.input)).not.toBeNull();
  });

  it('turns the Instagram sample into one hashtag, as a job does, and keeps a profile sample a plain handle', () => {
    const tag = trySampleFor(PlatformReadKind.INSTAGRAM_HASHTAG, 'INSTAGRAM' as never, 'space x!');
    expect(tag).toEqual({ shown: 'space x!', input: 'spacex' });
    expect(trySampleFor(PlatformReadKind.X_PROFILE, 'X' as never, '@nasa')?.input).toBe('nasa');
  });

  it('refuses text a job would never send', () => {
    const refused: Array<[PlatformReadKind, string, string]> = [
      [PlatformReadKind.YOUTUBE_TRANSCRIPT, 'YOUTUBE', 'https://example.org/watch?v=1'],
      [PlatformReadKind.YOUTUBE_TRANSCRIPT, 'YOUTUBE', 'https://user:pw@www.youtube.com/watch?v=1'],
      [
        PlatformReadKind.YOUTUBE_TRANSCRIPT,
        'YOUTUBE',
        'https://www.youtube.com/watch?v=1&token=abc',
      ],
      [PlatformReadKind.REDDIT_POST, 'REDDIT', 'https://www.reddit.com/r/python/'],
      [PlatformReadKind.X_PROFILE, 'X', 'two words'],
      [PlatformReadKind.X_PROFILE, 'X', 'a'.repeat(400)],
      [PlatformReadKind.REDDIT_SEARCH, 'REDDIT', 'mail me at someone@example.com'],
      [PlatformReadKind.REDDIT_SEARCH, 'REDDIT', 'a'.repeat(400)],
    ];
    for (const [what, platform, text] of refused) {
      expect(
        trySampleFor(what, platform as never, text),
        `${what} ${text.slice(0, 30)}`,
      ).toBeNull();
    }
  });

  it('treats blank text as no override', () => {
    expect(trySampleFor(PlatformReadKind.REDDIT_SEARCH, 'REDDIT' as never, '   ')?.input).toBe(
      VENDOR_TRY_SAMPLES.get(PlatformReadKind.REDDIT_SEARCH),
    );
  });
});
