import { SearchProviderPurpose } from '../../../generated/prisma';
import { PlatformReadKind, VendorPlatform } from '../enums/platform-read-kind.enum';
import type {
  SearchProviderSeedRow,
  SearchProviderTemplateSeed,
} from '../../search/types/search-provider-template.types';
import type { VendorFields } from '../schemas/vendor-read-config.schema';

/**
 * Ready set-ups for paid vendor reads of public content (ADR-309): the Serpent social endpoints (mapped HTTP) and
 * the Apify actors (actor run). They are rows of the templates table, seeded by the same seeder as the search
 * templates, and every provider row made from them is switched OFF with no key (rule 76: nothing changes on
 * deploy). Each carries its recorded reply as a test fixture (`__tests__/fixtures`).
 *
 * Status: the Serpent parameters and reply fields are the ones recorded in the 2026-12-13 paid trials, with the
 * vendor's public documentation where a trial did not reach (Reddit post, TikTok, Instagram posts). Not recorded
 * live: the Instagram post field names, and the actors' author and date sub-fields. A row's Test button proves a row
 * with its key; a wrong path shows there as a fixed error, never as a wrong answer.
 *
 * Public content only: no template carries a login, cookie, session, token or private-profile option, and none may
 * (the save check refuses one). TikTok and Reddit go through Serpent only.
 */

const SERPENT_BASE = 'https://apiserpent.com';
const REDDIT_ORIGIN = 'https://www.reddit.com';
const APIFY_BASE = 'https://api.apify.com';
const ERRORS = { outOfCredit: [402], rateLimited: [429], retryable: [502, 503, 504] };
const TEST_NOTE = ' Press Test after saving: it proves the key.';
const PUBLIC_NOTE = ' Public content only: no login, cookie or private profile.';

type SerpentRequestExtras = {
  countParam?: string;
  countMax?: number;
  fixed?: Record<string, string | number | boolean>;
};

const serpentRead = (
  path: string,
  inputParam: string,
  itemsPath: string,
  fields: VendorFields,
  extras: SerpentRequestExtras,
): Record<string, unknown> => ({
  mapping: {
    version: 1,
    request: { method: 'GET', path, queryParam: inputParam, ...extras },
    auth: { in: 'HEADER', name: 'X-API-Key' },
    response: {
      itemsPath,
      fields: { title: fields.title ?? 'title', url: fields.url ?? 'url' },
    },
    paging: { style: 'NONE', perPage: 20, maxPages: 1 },
    errors: ERRORS,
    health: { query: 'test' },
  },
});

function serpent(input: {
  slug: string;
  label: string;
  description: string;
  platform: VendorPlatform;
  what: PlatformReadKind;
  path: string;
  inputParam: string;
  itemsPath: string;
  fields: VendorFields;
  extras?: SerpentRequestExtras;
  costMicroUsdPerCall: number;
  sortOrder: number;
}): SearchProviderTemplateSeed {
  const base = serpentRead(
    input.path,
    input.inputParam,
    input.itemsPath,
    input.fields,
    input.extras ?? {},
  );
  return {
    slug: input.slug,
    vendor: 'serpent',
    label: input.label,
    description: `${input.description}${PUBLIC_NOTE}${TEST_NOTE}`,
    kind: 'GENERIC_HTTP',
    purpose: SearchProviderPurpose.PLATFORM_READ,
    baseUrl: SERPENT_BASE,
    config: {
      publicConfig: {
        ...base,
        read: {
          platform: input.platform,
          what: input.what,
          itemsPath: input.itemsPath,
          fields: input.fields,
        },
      },
      needsKey: true,
    },
    platform: input.platform,
    deepResearchOnly: true,
    costMicroUsdPerCall: input.costMicroUsdPerCall,
    timeoutMs: 45_000,
    defaultPriority: 100,
    sortOrder: input.sortOrder,
  };
}

function actor(input: {
  slug: string;
  label: string;
  description: string;
  platform: VendorPlatform;
  what: PlatformReadKind;
  actorId: string;
  input: Record<string, unknown>;
  itemsPath?: string;
  fields: VendorFields;
  maxItems: number;
  maxChargeUsd: number;
  sortOrder: number;
}): SearchProviderTemplateSeed {
  return {
    slug: input.slug,
    vendor: 'apify',
    label: input.label,
    description: `${input.description}${PUBLIC_NOTE} A run takes seconds to minutes, so it is used by Deep research jobs only.${TEST_NOTE}`,
    kind: 'ACTOR_RUN',
    purpose: SearchProviderPurpose.PLATFORM_READ,
    baseUrl: APIFY_BASE,
    config: {
      publicConfig: {
        actor: {
          actorId: input.actorId,
          input: input.input,
          ...(input.itemsPath === undefined ? {} : { itemsPath: input.itemsPath }),
          fields: input.fields,
          maxItems: input.maxItems,
          maxChargeUsd: input.maxChargeUsd,
        },
        read: { platform: input.platform, what: input.what },
      },
      needsKey: true,
    },
    platform: input.platform,
    deepResearchOnly: true,
    costMicroUsdPerCall: Math.round(input.maxChargeUsd * 1_000_000),
    timeoutMs: 180_000,
    defaultPriority: 100,
    sortOrder: input.sortOrder,
  };
}

export const PLATFORM_READ_TEMPLATE_SEEDS: readonly SearchProviderTemplateSeed[] = [
  serpent({
    slug: 'serpent-youtube-transcript',
    label: 'Serpent YouTube transcript',
    description: 'The full transcript of a public YouTube video, in the language the video has.',
    platform: VendorPlatform.YOUTUBE,
    what: PlatformReadKind.YOUTUBE_TRANSCRIPT,
    path: '/api/social/youtube/transcript',
    inputParam: 'video',
    itemsPath: '',
    fields: { title: 'title', text: 'text', author: 'channel' },
    extras: { fixed: { output: 'text' } },
    costMicroUsdPerCall: 200,
    sortOrder: 100,
  }),
  serpent({
    slug: 'serpent-youtube-comments',
    label: 'Serpent YouTube comments',
    description: 'The newest public comments under a YouTube video.',
    platform: VendorPlatform.YOUTUBE,
    what: PlatformReadKind.YOUTUBE_COMMENTS,
    path: '/api/social/youtube/comments',
    inputParam: 'video',
    itemsPath: 'comments',
    fields: { text: 'text', author: 'author', publishedAt: 'published' },
    extras: { fixed: { sort: 'newest' } },
    costMicroUsdPerCall: 200,
    sortOrder: 101,
  }),
  serpent({
    slug: 'serpent-youtube-search',
    label: 'Serpent YouTube search',
    description: 'Public YouTube videos for search words.',
    platform: VendorPlatform.YOUTUBE,
    what: PlatformReadKind.YOUTUBE_SEARCH,
    path: '/api/social/youtube/search',
    inputParam: 'q',
    itemsPath: 'results',
    fields: {
      title: 'title',
      url: 'url',
      text: 'description',
      author: 'channelTitle',
      publishedAt: 'publishedAt',
    },
    extras: { countParam: 'num', countMax: 50 },
    costMicroUsdPerCall: 200,
    sortOrder: 102,
  }),
  serpent({
    slug: 'serpent-reddit-search',
    label: 'Serpent Reddit search',
    description:
      'Public Reddit posts for search words (titles, authors and links; the post body is read with the post link).',
    platform: VendorPlatform.REDDIT,
    what: PlatformReadKind.REDDIT_SEARCH,
    path: '/api/reddit/search',
    inputParam: 'q',
    itemsPath: 'results',
    fields: { title: 'title', url: 'permalink', author: 'author', urlPrefix: REDDIT_ORIGIN },
    extras: { countParam: 'limit', countMax: 100 },
    costMicroUsdPerCall: 120,
    sortOrder: 110,
  }),
  serpent({
    slug: 'serpent-reddit-post',
    label: 'Serpent Reddit post',
    description:
      'The public comments of one Reddit post, from its link (the community and post id are taken from the link).',
    platform: VendorPlatform.REDDIT,
    what: PlatformReadKind.REDDIT_POST,
    path: '/api/reddit/comments',
    inputParam: 'post_id',
    itemsPath: 'comments',
    fields: {
      url: 'permalink',
      text: 'body',
      author: 'author',
      publishedAt: 'created_at',
      urlPrefix: REDDIT_ORIGIN,
    },
    extras: { countParam: 'limit', countMax: 100 },
    costMicroUsdPerCall: 120,
    sortOrder: 111,
  }),
  serpent({
    slug: 'serpent-tiktok-search',
    label: 'Serpent TikTok search',
    description: 'Public TikTok videos for search words. Slow (up to about 40 seconds).',
    platform: VendorPlatform.TIKTOK,
    what: PlatformReadKind.TIKTOK_SEARCH,
    path: '/api/tiktok/search',
    inputParam: 'q',
    itemsPath: 'items',
    fields: {
      url: 'video_url',
      text: 'description',
      author: 'author',
      publishedAt: 'created_at',
    },
    extras: { countParam: 'limit', countMax: 100 },
    costMicroUsdPerCall: 3_000,
    sortOrder: 120,
  }),
  serpent({
    slug: 'serpent-telegram-channel',
    label: 'Serpent Telegram channel',
    description: 'The latest posts of a public Telegram channel (by channel name).',
    platform: VendorPlatform.TELEGRAM,
    what: PlatformReadKind.TELEGRAM_CHANNEL,
    path: '/api/telegram/channel',
    inputParam: 'channel',
    itemsPath: 'posts',
    fields: { url: 'url', text: 'text', author: 'author', publishedAt: 'date' },
    costMicroUsdPerCall: 100,
    sortOrder: 130,
  }),
  serpent({
    slug: 'serpent-threads-profile',
    label: 'Serpent Threads profile',
    description: 'The latest public posts of a Threads account (by handle).',
    platform: VendorPlatform.THREADS,
    what: PlatformReadKind.THREADS_PROFILE,
    path: '/api/threads/profile',
    inputParam: 'username',
    itemsPath: 'posts',
    fields: { url: 'url', text: 'text', publishedAt: 'date' },
    costMicroUsdPerCall: 100,
    sortOrder: 140,
  }),
  serpent({
    slug: 'serpent-instagram-profile',
    label: 'Serpent Instagram profile',
    description:
      'The latest public posts of an Instagram account (by handle), with their captions. The post field names are from the vendor documentation, not a recorded call: check with Test.',
    platform: VendorPlatform.INSTAGRAM,
    what: PlatformReadKind.INSTAGRAM_PROFILE,
    path: '/api/social/instagram/profile',
    inputParam: 'username',
    itemsPath: 'recentPosts',
    fields: { url: 'permalink', text: 'caption', publishedAt: 'date' },
    extras: { fixed: { include_post_details: true } },
    costMicroUsdPerCall: 4_000,
    sortOrder: 150,
  }),
  serpent({
    slug: 'serpent-x-profile',
    label: 'Serpent X profile',
    description: 'The latest public posts of an X account (by handle). Lookup only: no search.',
    platform: VendorPlatform.X,
    what: PlatformReadKind.X_PROFILE,
    path: '/api/x/profile',
    inputParam: 'handle',
    itemsPath: 'profile.recent_posts',
    fields: { url: 'url', text: 'text', publishedAt: 'created_at' },
    costMicroUsdPerCall: 100,
    sortOrder: 160,
  }),
  serpent({
    slug: 'serpent-substack-posts',
    label: 'Serpent Substack posts',
    description: 'The latest public posts of a Substack publication (by name).',
    platform: VendorPlatform.SUBSTACK,
    what: PlatformReadKind.SUBSTACK_POSTS,
    path: '/api/substack/posts',
    inputParam: 'publication',
    itemsPath: 'posts',
    fields: { title: 'title', url: 'url', text: 'subtitle', publishedAt: 'published_at' },
    costMicroUsdPerCall: 100,
    sortOrder: 170,
  }),
  actor({
    slug: 'apify-x-search',
    label: 'Apify X keyword search',
    description: 'Recent public posts on X for search words.',
    platform: VendorPlatform.X,
    what: PlatformReadKind.X_SEARCH,
    actorId: 'apidojo/tweet-scraper',
    input: { searchTerms: ['{{query}}'], maxItems: '{{limit}}', sort: 'Latest' },
    fields: { url: 'url', text: 'text', author: 'author.userName', publishedAt: 'createdAt' },
    maxItems: 50,
    maxChargeUsd: 0.1,
    sortOrder: 200,
  }),
  actor({
    slug: 'apify-facebook-search',
    label: 'Apify Facebook post search',
    description:
      'Public Facebook posts for search words. The dearest platform: it has its own money cap and its own switch.',
    platform: VendorPlatform.FACEBOOK,
    what: PlatformReadKind.FACEBOOK_SEARCH,
    actorId: 'apify/facebook-search-scraper',
    input: { categories: ['{{query}}'], searchType: 'posts', resultsLimit: '{{limit}}' },
    fields: { url: 'url', text: 'text', author: 'pageName', publishedAt: 'time' },
    maxItems: 30,
    maxChargeUsd: 0.15,
    sortOrder: 210,
  }),
  actor({
    slug: 'apify-instagram-hashtag',
    label: 'Apify Instagram hashtag',
    description: 'Public Instagram posts under a hashtag made from the search words.',
    platform: VendorPlatform.INSTAGRAM,
    what: PlatformReadKind.INSTAGRAM_HASHTAG,
    actorId: 'apify/instagram-hashtag-scraper',
    input: { hashtags: ['{{query}}'], resultsType: 'posts', resultsLimit: '{{limit}}' },
    fields: { url: 'url', text: 'caption', author: 'ownerUsername', publishedAt: 'timestamp' },
    maxItems: 30,
    maxChargeUsd: 0.1,
    sortOrder: 220,
  }),
  actor({
    slug: 'apify-linkedin-search',
    label: 'Apify LinkedIn post search',
    description: 'Public LinkedIn posts for search words. No cookies or account are used.',
    platform: VendorPlatform.LINKEDIN,
    what: PlatformReadKind.LINKEDIN_SEARCH,
    actorId: 'harvestapi/linkedin-post-search',
    input: { searchQueries: ['{{query}}'], maxPosts: '{{limit}}' },
    fields: {
      url: 'linkedinUrl',
      text: 'content',
      author: 'author.name',
      publishedAt: 'postedAt.date',
    },
    maxItems: 30,
    maxChargeUsd: 0.1,
    sortOrder: 230,
  }),
  actor({
    slug: 'apify-page-reader',
    label: 'Apify page reader',
    description:
      'Any public page as clean text: the last step for a page our own server could not read.',
    platform: VendorPlatform.WEB,
    what: PlatformReadKind.PAGE_READER,
    actorId: 'apify/rag-web-browser',
    input: { query: '{{query}}', maxResults: 1 },
    fields: { title: 'metadata.title', url: 'metadata.url', text: 'markdown' },
    maxItems: 1,
    maxChargeUsd: 0.05,
    sortOrder: 240,
  }),
];

/** One OFF row per template; the seeder adds a row only when its name is missing and never touches an existing one. */
export const PLATFORM_READ_ROW_SEEDS: readonly SearchProviderSeedRow[] =
  PLATFORM_READ_TEMPLATE_SEEDS.map((template) => ({
    name: template.label,
    description: `${template.label} (paid read of public content). Off until a vendor key is stored.`,
    templateSlug: template.slug,
    defaultOn: false,
  }));
