import { CredibilityReason } from '../enums/credibility-reason.enum';
import { SourceClass } from '../enums/source-class.enum';

/** Starting score of each publisher class, before the page-level adjustments. */
export const SOURCE_CLASS_BASE_SCORES: ReadonlyMap<SourceClass, number> = new Map<
  SourceClass,
  number
>([
  [SourceClass.OFFICIAL, 0.8],
  [SourceClass.ACADEMIC, 0.8],
  [SourceClass.REFERENCE, 0.65],
  [SourceClass.NEWS, 0.6],
  [SourceClass.TECHNICAL, 0.6],
  [SourceClass.WEB, 0.45],
  [SourceClass.COMMERCE, 0.35],
  [SourceClass.VIDEO, 0.3],
  [SourceClass.FORUM, 0.3],
  [SourceClass.SOCIAL, 0.25],
]);

export const SOURCE_SCORE_ADJUSTMENTS: ReadonlyMap<CredibilityReason, number> = new Map<
  CredibilityReason,
  number
>([
  [CredibilityReason.PUBLISHER_CLASS, 0],
  [CredibilityReason.PAGE_READ, 0.1],
  [CredibilityReason.SNIPPET_ONLY, -0.15],
  [CredibilityReason.PAGE_NOT_READABLE, -0.2],
  [CredibilityReason.DATED, 0.05],
  [CredibilityReason.COPY_OF_ANOTHER_SOURCE, -0.1],
  [CredibilityReason.INSTRUCTIONS_IN_PAGE, -0.25],
]);

export const CREDIBILITY_HIGH_MIN_SCORE = 0.75;
export const CREDIBILITY_MEDIUM_MIN_SCORE = 0.45;

/** Platform registry categories (B3) mapped to a publisher class. */
export const PLATFORM_CATEGORY_SOURCE_CLASS: ReadonlyMap<string, SourceClass> = new Map([
  ['NEWS', SourceClass.NEWS],
  ['ACADEMIC', SourceClass.ACADEMIC],
  ['TECHNICAL', SourceClass.TECHNICAL],
  ['SOCIAL', SourceClass.SOCIAL],
  ['VIDEO', SourceClass.VIDEO],
  ['FORUM', SourceClass.FORUM],
  ['OFFICIAL', SourceClass.OFFICIAL],
  ['REFERENCE', SourceClass.REFERENCE],
  ['COMMERCE', SourceClass.COMMERCE],
]);

/**
 * A host is OFFICIAL when it ends in a government or inter-government suffix:
 * `nasa.gov`, `mohp.gov.eg`, `gouv.fr`, `gob.mx`, `go.jp`, `who.int`.
 */
export const OFFICIAL_HOST_PATTERN =
  /(?:^|\.)(?:gov|mil|int|gouv\.[a-z]{2}|gob\.[a-z]{2}|gov\.[a-z]{2}|go\.(?:jp|kr|id|th|ke|tz|cr))$/u;
/** Universities: `mit.edu`, `ox.ac.uk`, `cu.edu.eg`. */
export const ACADEMIC_HOST_PATTERN = /(?:^|\.)(?:edu|edu\.[a-z]{2}|ac\.[a-z]{2})$/u;

/** Well-known hosts, matched on a label boundary; first match wins. */
export const SOURCE_CLASS_HOSTS: ReadonlyArray<readonly [SourceClass, readonly string[]]> = [
  [SourceClass.OFFICIAL, ['europa.eu', 'un.org', 'nhs.uk']],
  [
    SourceClass.ACADEMIC,
    [
      'doi.org',
      'arxiv.org',
      'nature.com',
      'science.org',
      'sciencedirect.com',
      'springer.com',
      'wiley.com',
      'pubmed.ncbi.nlm.nih.gov',
      'semanticscholar.org',
      'openalex.org',
      'thelancet.com',
      'nejm.org',
      'bmj.com',
      'jamanetwork.com',
    ],
  ],
  [SourceClass.REFERENCE, ['wikipedia.org', 'britannica.com', 'merriam-webster.com']],
  [
    SourceClass.NEWS,
    [
      'reuters.com',
      'apnews.com',
      'bbc.com',
      'bbc.co.uk',
      'aljazeera.com',
      'aljazeera.net',
      'theguardian.com',
      'nytimes.com',
      'bloomberg.com',
      'ft.com',
      'lemonde.fr',
      'elpais.com',
      'spiegel.de',
      'afp.com',
    ],
  ],
  [
    SourceClass.TECHNICAL,
    ['github.com', 'developer.mozilla.org', 'npmjs.com', 'pypi.org', 'stackoverflow.com'],
  ],
  [SourceClass.FORUM, ['reddit.com', 'quora.com', 'news.ycombinator.com', 'stackexchange.com']],
  [
    SourceClass.SOCIAL,
    ['x.com', 'twitter.com', 'facebook.com', 'instagram.com', 'linkedin.com', 'tiktok.com', 't.me'],
  ],
  [SourceClass.VIDEO, ['youtube.com', 'youtu.be', 'vimeo.com', 'dailymotion.com']],
  [SourceClass.COMMERCE, ['amazon.com', 'ebay.com', 'aliexpress.com', 'noon.com', 'jumia.com.eg']],
];
