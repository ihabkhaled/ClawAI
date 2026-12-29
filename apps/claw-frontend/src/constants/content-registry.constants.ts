import { CODING_AGENT_INSTALL_PATH, CODING_AGENT_PATH } from '@/constants/coding-agent.constants';
import {
  COMPARE_MODELS_HUB_PATH,
  COMPARE_MODELS_HUB_SLUG,
  COMPARE_MODELS_REVIEW_DATE,
  MODEL_FAMILY_PAIR_ORDER,
  getModelFamilyPairPath,
  getModelFamilyPairSlug,
} from '@/constants/compare-models.constants';
import {
  DEEP_RESEARCH_MARKETING_PATH,
  DEEP_RESEARCH_PUBLIC_PAGE_LAUNCHED,
  DEEP_RESEARCH_REVIEW_DATE,
  DEEP_RESEARCH_SLUG,
  READING_THE_WEB_PATH,
  READING_THE_WEB_SLUG,
} from '@/constants/deep-research-marketing.constants';
import {
  getFeatureCapabilityReviewDate,
  FEATURES_CAPABILITY_ORDER,
  getFeatureCapabilityPath,
  getFeatureCapabilitySlug,
} from '@/constants/features-cluster.constants';
import {
  HIGHLIGHT_STUDIO_MARKETING_PATH,
  HIGHLIGHT_STUDIO_REVIEW_DATE,
  HIGHLIGHT_STUDIO_SLUG,
} from '@/constants/highlight-studio-marketing.constants';
import {
  INTEGRATIONS_HUB_PATH,
  INTEGRATIONS_HUB_SLUG,
  INTEGRATIONS_REVIEW_DATE,
  INTEGRATION_TOPIC_ORDER,
  getIntegrationPath,
  getIntegrationSlug,
} from '@/constants/integrations.constants';
import {
  LEARN_HUB_PATH,
  LEARN_HUB_SLUG,
  LEARN_REVIEW_DATE,
  LEARN_TOPIC_ORDER,
  getLearnTopicPath,
  getLearnTopicSlug,
} from '@/constants/learn.constants';
import {
  LIVE_INTELLIGENCE_MARKETING_PATH,
  LIVE_INTELLIGENCE_PLATFORMS_PATH,
  LIVE_INTELLIGENCE_PLATFORMS_SLUG,
  LIVE_INTELLIGENCE_SLUG,
} from '@/constants/live-intelligence-marketing.constants';
import {
  MODEL_FIT_HUB_PATH,
  MODEL_FIT_HUB_SLUG,
  MODEL_FIT_REVIEW_DATE,
  MODEL_FIT_TASK_ORDER,
  getModelFitTaskPath,
  getModelFitTaskSlug,
} from '@/constants/model-fit.constants';
import {
  MODELS_HUB_PATH,
  MODELS_HUB_SLUG,
  MODELS_REVIEW_DATE,
  MODEL_PROVIDER_ORDER,
  getModelProviderPath,
  getModelProviderSlug,
} from '@/constants/models.constants';
import {
  PLATFORM_CONNECTIONS_MARKETING_PATH,
  PLATFORM_CONNECTIONS_PUBLIC_PAGE_LAUNCHED,
  PLATFORM_CONNECTIONS_REVIEW_DATE,
  PLATFORM_CONNECTIONS_SLUG,
} from '@/constants/platform-connections-marketing.constants';
import {
  PROMPTS_HUB_PATH,
  PROMPTS_HUB_SLUG,
  PROMPTS_REVIEW_DATE,
  PROMPT_GUIDE_TOPIC_ORDER,
  getPromptGuideTopicPath,
  getPromptGuideTopicSlug,
} from '@/constants/prompts.constants';
import {
  COMPARISON_HUB_PATH,
  COMPARISON_PATH_BY_RIVAL,
  COMPARISON_REVIEW_DATE,
  COMPARISON_RIVAL_ORDER,
  COMPARISON_SLUG_BY_RIVAL,
} from '@/constants/public-comparison.constants';
import { PUBLIC_COMMERCE_POLICY_EFFECTIVE_DATE } from '@/constants/public-contact.constants';
import { resolvePublicPageSeo } from '@/constants/public-page-seo-registry.constants';
import { THREADS_MARKETING_PATH } from '@/constants/threads-marketing.constants';
import {
  USE_CASES_REVIEW_DATE,
  USE_CASES_TASK_ORDER,
  getUseCaseTaskPath,
  getUseCaseTaskSlug,
} from '@/constants/use-cases-cluster.constants';
import {
  VIDEO_IN_CHAT_MARKETING_PATH,
  VIDEO_IN_CHAT_PUBLIC_PAGE_LAUNCHED,
  VIDEO_IN_CHAT_REVIEW_DATE,
  VIDEO_IN_CHAT_SLUG,
} from '@/constants/video-in-chat-marketing.constants';
import {
  AdEligibility,
  ContentCategory,
  ContentLifecycleStatus,
  ContentReviewStatus,
  FeedEligibility,
  Indexability,
  StructuredDataType,
} from '@/enums';
import { LaunchPublicPageSlug } from '@/enums/launch-public-page-slug.enum';
import { Locale } from '@/enums/locale.enum';
import { PublicLaunchPageSlug } from '@/enums/public-launch-page-slug.enum';
import type {
  ContentRegistryEntry,
  LocalizedContentMetadata,
  PublicContentDefinition,
} from '@/types/content-registry.types';

const REVIEW_DATE = '2026-07-27';

type PublishedContentConfig = {
  /**
   * `LaunchPublicPageSlug` for the original 28 pages; a derived string for a
   * cluster child (`learn/what-is-rag`). `PublicContentDefinition.slug` has
   * always been `string`, and a cluster cannot enumerate its slugs in that enum
   * without hand-writing one member per page — the thing ADR-084 exists to
   * avoid.
   */
  slug: LaunchPublicPageSlug | string;
  path: string;
  category: ContentCategory;
  adEligibility: AdEligibility;
  /**
   * Whether the page belongs in the RSS feeds.
   *
   * Explicit on every entry, with no default, so a new page cannot join the
   * feeds by omission. Every indexable page used to be a feed item, which meant
   * subscribers were notified about the cookie policy.
   */
  feedEligibility: FeedEligibility;
  structuredDataType: StructuredDataType;
  relatedSlugs: readonly string[];
  /**
   * When this page's claims were last checked, if that is not the site-wide
   * review date. Comparison pages describe other vendors' products, which
   * change on their own schedule, so they carry their own date rather than
   * inheriting one that says nothing about them.
   */
  reviewDate?: string;
};

const PUBLISHED_CONTENT_CONFIGS: ReadonlyArray<PublishedContentConfig> = [
  {
    slug: LaunchPublicPageSlug.HOME,
    path: '/',
    category: ContentCategory.HOME,
    adEligibility: AdEligibility.ELIGIBLE,
    feedEligibility: FeedEligibility.PUBLISHABLE,
    structuredDataType: StructuredDataType.WEBSITE,
    relatedSlugs: ['about', 'features', 'pricing'],
  },
  {
    slug: 'threads/discover',
    path: '/threads/discover',
    category: ContentCategory.GUIDE,
    adEligibility: AdEligibility.INELIGIBLE,
    feedEligibility: FeedEligibility.PUBLISHABLE,
    structuredDataType: StructuredDataType.WEB_PAGE,
    relatedSlugs: ['features', 'how-it-works'],
    reviewDate: '2026-10-05',
  },
  // The public, read-only Threads board for guests (ADR-178 addendum): searchable,
  // filterable, every action behind a sign-in prompt. Indexable, linked from marketing.
  {
    slug: 'threads/board',
    path: '/threads/board',
    category: ContentCategory.GUIDE,
    adEligibility: AdEligibility.INELIGIBLE,
    feedEligibility: FeedEligibility.PUBLISHABLE,
    structuredDataType: StructuredDataType.WEB_PAGE,
    relatedSlugs: ['threads/discover', 'features', 'how-it-works'],
    reviewDate: '2026-10-14',
  },
  {
    slug: LaunchPublicPageSlug.ABOUT,
    path: '/about',
    category: ContentCategory.ABOUT,
    adEligibility: AdEligibility.INELIGIBLE,
    feedEligibility: FeedEligibility.PUBLISHABLE,
    structuredDataType: StructuredDataType.WEB_PAGE,
    relatedSlugs: ['architecture', 'features', 'security-and-privacy'],
  },
  {
    slug: LaunchPublicPageSlug.ACCEPTABLE_USE,
    path: '/acceptable-use',
    category: ContentCategory.LEGAL,
    adEligibility: AdEligibility.INELIGIBLE,
    feedEligibility: FeedEligibility.NOT_PUBLISHABLE,
    structuredDataType: StructuredDataType.WEB_PAGE,
    relatedSlugs: ['terms', 'privacy', 'contact'],
  },
  {
    slug: LaunchPublicPageSlug.ARCHITECTURE,
    path: '/architecture',
    category: ContentCategory.ARCHITECTURE,
    adEligibility: AdEligibility.ELIGIBLE,
    feedEligibility: FeedEligibility.PUBLISHABLE,
    structuredDataType: StructuredDataType.TECH_ARTICLE,
    relatedSlugs: ['features', 'security-and-privacy', 'local-first-ai'],
  },
  {
    slug: LaunchPublicPageSlug.CONTACT,
    path: '/contact',
    category: ContentCategory.CONTACT,
    adEligibility: AdEligibility.INELIGIBLE,
    feedEligibility: FeedEligibility.NOT_PUBLISHABLE,
    structuredDataType: StructuredDataType.WEB_PAGE,
    relatedSlugs: ['faq', 'local-first-ai', 'security-and-privacy'],
  },
  {
    slug: LaunchPublicPageSlug.COOKIES,
    path: '/cookies',
    category: ContentCategory.LEGAL,
    adEligibility: AdEligibility.INELIGIBLE,
    feedEligibility: FeedEligibility.NOT_PUBLISHABLE,
    structuredDataType: StructuredDataType.WEB_PAGE,
    relatedSlugs: ['privacy', 'terms'],
  },
  // The commerce policies (delivery, refund): legal, not news, and dated by
  // their own effective date rather than the launch review date.
  {
    slug: PublicLaunchPageSlug.DELIVERY_SHIPPING,
    path: '/delivery-shipping',
    category: ContentCategory.LEGAL,
    adEligibility: AdEligibility.INELIGIBLE,
    feedEligibility: FeedEligibility.NOT_PUBLISHABLE,
    structuredDataType: StructuredDataType.WEB_PAGE,
    relatedSlugs: ['refund-cancellation', 'terms', 'pricing'],
    reviewDate: PUBLIC_COMMERCE_POLICY_EFFECTIVE_DATE,
  },
  {
    slug: PublicLaunchPageSlug.REFUND_CANCELLATION,
    path: '/refund-cancellation',
    category: ContentCategory.LEGAL,
    adEligibility: AdEligibility.INELIGIBLE,
    feedEligibility: FeedEligibility.NOT_PUBLISHABLE,
    structuredDataType: StructuredDataType.WEB_PAGE,
    relatedSlugs: ['delivery-shipping', 'terms', 'pricing'],
    reviewDate: PUBLIC_COMMERCE_POLICY_EFFECTIVE_DATE,
  },
  {
    slug: LaunchPublicPageSlug.FAQ,
    path: '/faq',
    category: ContentCategory.FAQ,
    adEligibility: AdEligibility.ELIGIBLE,
    feedEligibility: FeedEligibility.PUBLISHABLE,
    structuredDataType: StructuredDataType.FAQ_PAGE,
    relatedSlugs: ['pricing', 'supported-models', 'contact'],
  },
  {
    slug: LaunchPublicPageSlug.FEATURES,
    path: '/features',
    category: ContentCategory.FEATURES,
    adEligibility: AdEligibility.ELIGIBLE,
    feedEligibility: FeedEligibility.PUBLISHABLE,
    structuredDataType: StructuredDataType.SOFTWARE_APPLICATION,
    relatedSlugs: ['how-it-works', 'supported-models', 'use-cases'],
  },
  {
    slug: LaunchPublicPageSlug.HOW_IT_WORKS,
    path: '/how-it-works',
    category: ContentCategory.HOW_IT_WORKS,
    adEligibility: AdEligibility.ELIGIBLE,
    feedEligibility: FeedEligibility.PUBLISHABLE,
    structuredDataType: StructuredDataType.WEB_PAGE,
    relatedSlugs: ['features', 'pricing', 'architecture'],
  },
  {
    slug: LaunchPublicPageSlug.LOCAL_FIRST_AI,
    path: '/local-first-ai',
    category: ContentCategory.LOCAL_FIRST,
    adEligibility: AdEligibility.INELIGIBLE,
    feedEligibility: FeedEligibility.PUBLISHABLE,
    structuredDataType: StructuredDataType.WEB_PAGE,
    relatedSlugs: ['contact', 'architecture', 'security-and-privacy'],
  },
  {
    slug: LaunchPublicPageSlug.PRICING,
    path: '/pricing',
    category: ContentCategory.PRICING,
    adEligibility: AdEligibility.INELIGIBLE,
    feedEligibility: FeedEligibility.PUBLISHABLE,
    structuredDataType: StructuredDataType.WEB_PAGE,
    relatedSlugs: ['features', 'supported-models', 'faq'],
  },
  {
    slug: LaunchPublicPageSlug.PRIVACY,
    path: '/privacy',
    category: ContentCategory.LEGAL,
    adEligibility: AdEligibility.INELIGIBLE,
    feedEligibility: FeedEligibility.NOT_PUBLISHABLE,
    structuredDataType: StructuredDataType.WEB_PAGE,
    relatedSlugs: ['security-and-privacy', 'cookies', 'terms'],
  },
  {
    slug: LaunchPublicPageSlug.SECURITY_AND_PRIVACY,
    path: '/security-and-privacy',
    category: ContentCategory.SECURITY_PRIVACY,
    adEligibility: AdEligibility.INELIGIBLE,
    feedEligibility: FeedEligibility.PUBLISHABLE,
    structuredDataType: StructuredDataType.WEB_PAGE,
    relatedSlugs: ['privacy', 'architecture', 'local-first-ai'],
  },
  {
    slug: LaunchPublicPageSlug.SUPPORTED_MODELS,
    path: '/supported-models',
    category: ContentCategory.PROVIDERS,
    adEligibility: AdEligibility.INELIGIBLE,
    feedEligibility: FeedEligibility.PUBLISHABLE,
    structuredDataType: StructuredDataType.WEB_PAGE,
    relatedSlugs: ['features', 'pricing', 'how-it-works'],
  },
  {
    slug: LaunchPublicPageSlug.TERMS,
    path: '/terms',
    category: ContentCategory.LEGAL,
    adEligibility: AdEligibility.INELIGIBLE,
    feedEligibility: FeedEligibility.NOT_PUBLISHABLE,
    structuredDataType: StructuredDataType.WEB_PAGE,
    relatedSlugs: ['acceptable-use', 'privacy', 'cookies'],
  },
  {
    slug: LaunchPublicPageSlug.USE_CASES,
    path: '/use-cases',
    category: ContentCategory.USE_CASES,
    adEligibility: AdEligibility.ELIGIBLE,
    feedEligibility: FeedEligibility.PUBLISHABLE,
    structuredDataType: StructuredDataType.WEB_PAGE,
    relatedSlugs: ['features', 'how-it-works', 'pricing'],
  },
  // The VS Code extension. Ad-eligible: this is ClawAI's own product surface,
  // not a comparison of anyone else's, and it is the page most likely to be
  // found by somebody searching for an editor integration rather than for a
  // chat app.
  {
    slug: LaunchPublicPageSlug.CODING_AGENT,
    path: CODING_AGENT_PATH,
    category: ContentCategory.CODING_AGENT,
    adEligibility: AdEligibility.ELIGIBLE,
    feedEligibility: FeedEligibility.PUBLISHABLE,
    structuredDataType: StructuredDataType.SOFTWARE_APPLICATION,
    relatedSlugs: ['coding-agent/install', 'features', 'how-it-works'],
    reviewDate: '2026-12-29',
  },
  {
    slug: LaunchPublicPageSlug.CODING_AGENT_INSTALL,
    path: CODING_AGENT_INSTALL_PATH,
    category: ContentCategory.CODING_AGENT,
    adEligibility: AdEligibility.ELIGIBLE,
    feedEligibility: FeedEligibility.PUBLISHABLE,
    structuredDataType: StructuredDataType.FAQ_PAGE,
    relatedSlugs: ['coding-agent', 'features', 'pricing'],
  },
  // ClawAI Threads: the public introduction to the feature. `/threads` itself is the signed-in
  // owner portal, so the landing page lives under /features.
  {
    slug: LaunchPublicPageSlug.THREADS,
    path: THREADS_MARKETING_PATH,
    category: ContentCategory.FEATURES,
    adEligibility: AdEligibility.ELIGIBLE,
    feedEligibility: FeedEligibility.PUBLISHABLE,
    structuredDataType: StructuredDataType.FAQ_PAGE,
    relatedSlugs: ['threads/discover', 'features', 'how-it-works', 'pricing'],
    reviewDate: '2026-10-07',
  },
  // Live & Video Intelligence (ADR-221, renamed 2026-11-24): the public introduction and its
  // platforms list. `/live` is the signed-in portal screen.
  {
    slug: LIVE_INTELLIGENCE_SLUG,
    path: LIVE_INTELLIGENCE_MARKETING_PATH,
    category: ContentCategory.FEATURES,
    adEligibility: AdEligibility.ELIGIBLE,
    feedEligibility: FeedEligibility.PUBLISHABLE,
    structuredDataType: StructuredDataType.FAQ_PAGE,
    relatedSlugs: [
      LIVE_INTELLIGENCE_PLATFORMS_SLUG,
      'features',
      'how-it-works',
      'pricing',
      'features/threads',
    ],
    reviewDate: '2026-11-24',
  },
  {
    slug: LIVE_INTELLIGENCE_PLATFORMS_SLUG,
    path: LIVE_INTELLIGENCE_PLATFORMS_PATH,
    category: ContentCategory.FEATURES,
    // Ad-ineligible on purpose (rules/38): a page that is mostly a list of names is the shape a
    // reviewer reads as low-value inventory, however useful it is to a visitor.
    adEligibility: AdEligibility.INELIGIBLE,
    feedEligibility: FeedEligibility.PUBLISHABLE,
    structuredDataType: StructuredDataType.FAQ_PAGE,
    relatedSlugs: [LIVE_INTELLIGENCE_SLUG, 'features', 'pricing'],
    reviewDate: '2026-11-24',
  },
  // Highlight Studio (2026-11-29): the public introduction. `/highlights` is the signed-in
  // portal screen. Built ahead of the feature and published together with it (rule 66).
  {
    slug: HIGHLIGHT_STUDIO_SLUG,
    path: HIGHLIGHT_STUDIO_MARKETING_PATH,
    category: ContentCategory.FEATURES,
    adEligibility: AdEligibility.ELIGIBLE,
    feedEligibility: FeedEligibility.PUBLISHABLE,
    structuredDataType: StructuredDataType.FAQ_PAGE,
    relatedSlugs: [LIVE_INTELLIGENCE_SLUG, 'features', 'how-it-works', 'pricing'],
    reviewDate: HIGHLIGHT_STUDIO_REVIEW_DATE,
  },
  // Platform connections (2026-12-23, ADR-324): the public introduction. `/plugins/connections` is
  // the signed-in portal screen. Built together with the feature (rule 66); it names no platform.
  // NO entry at all until PLATFORM_CONNECTIONS_PUBLIC_PAGE_LAUNCHED flips (review K, H7): the page
  // is in no sitemap, llms.txt, feed, footer or hreflang set and the route answers 404.
  ...(PLATFORM_CONNECTIONS_PUBLIC_PAGE_LAUNCHED
    ? [
        {
          slug: PLATFORM_CONNECTIONS_SLUG,
          path: PLATFORM_CONNECTIONS_MARKETING_PATH,
          category: ContentCategory.FEATURES,
          adEligibility: AdEligibility.ELIGIBLE,
          feedEligibility: FeedEligibility.PUBLISHABLE,
          structuredDataType: StructuredDataType.FAQ_PAGE,
          relatedSlugs: ['features', 'how-it-works', 'security-and-privacy', 'pricing'],
          reviewDate: PLATFORM_CONNECTIONS_REVIEW_DATE,
        } satisfies PublishedContentConfig,
      ]
    : []),
  // Deep research (2026-12-17): built ahead of the feature (rule 66). There is NO entry at all until
  // DEEP_RESEARCH_PUBLIC_PAGE_LAUNCHED flips, so the page is in no sitemap, llms.txt, feed, footer
  // or hreflang set, and the route answers 404 (`deep-research-launch.ts`).
  ...(DEEP_RESEARCH_PUBLIC_PAGE_LAUNCHED
    ? [
        {
          slug: DEEP_RESEARCH_SLUG,
          path: DEEP_RESEARCH_MARKETING_PATH,
          category: ContentCategory.FEATURES,
          adEligibility: AdEligibility.ELIGIBLE,
          feedEligibility: FeedEligibility.PUBLISHABLE,
          structuredDataType: StructuredDataType.FAQ_PAGE,
          relatedSlugs: [READING_THE_WEB_SLUG, 'features', 'pricing'],
          reviewDate: DEEP_RESEARCH_REVIEW_DATE,
        } satisfies PublishedContentConfig,
      ]
    : []),
  // Voice and video in chat (2026-12-24, ADR-329): built ahead of the feature (rule 66). NO entry at all until
  // VIDEO_IN_CHAT_PUBLIC_PAGE_LAUNCHED flips: the page is in no sitemap, llms.txt, feed, footer or hreflang
  // set, and the route answers 404. The same key also gates the plans, billing and FAQ lines about video.
  ...(VIDEO_IN_CHAT_PUBLIC_PAGE_LAUNCHED
    ? [
        {
          slug: VIDEO_IN_CHAT_SLUG,
          path: VIDEO_IN_CHAT_MARKETING_PATH,
          category: ContentCategory.FEATURES,
          adEligibility: AdEligibility.ELIGIBLE,
          feedEligibility: FeedEligibility.PUBLISHABLE,
          structuredDataType: StructuredDataType.FAQ_PAGE,
          relatedSlugs: ['features', 'how-it-works', 'pricing'],
          reviewDate: VIDEO_IN_CHAT_REVIEW_DATE,
        } satisfies PublishedContentConfig,
      ]
    : []),
  // How the research reader behaves and how to ask us to stop (PLAN D9). True today, so published
  // at once: research-service already identifies itself and obeys robots.txt.
  {
    slug: READING_THE_WEB_SLUG,
    path: READING_THE_WEB_PATH,
    category: ContentCategory.GUIDE,
    adEligibility: AdEligibility.INELIGIBLE,
    feedEligibility: FeedEligibility.NOT_PUBLISHABLE,
    structuredDataType: StructuredDataType.WEB_PAGE,
    relatedSlugs: ['security-and-privacy', 'features', 'contact'],
    reviewDate: DEEP_RESEARCH_REVIEW_DATE,
  },
  // Comparison hub and its rival pages. Ad-ineligible on purpose: a page whose
  // job is to be a fair, checkable comparison of named competitors does not
  // also carry ad inventory.
  {
    slug: LaunchPublicPageSlug.COMPARE,
    path: COMPARISON_HUB_PATH,
    category: ContentCategory.COMPARISON,
    adEligibility: AdEligibility.INELIGIBLE,
    feedEligibility: FeedEligibility.PUBLISHABLE,
    structuredDataType: StructuredDataType.WEB_PAGE,
    relatedSlugs: ['features', 'pricing', 'supported-models'],
    reviewDate: COMPARISON_REVIEW_DATE,
  },
  // The /learn cluster: one hub plus one page per topic, fanned from the order
  // array (ADR-084). Ad-ELIGIBLE — these explain techniques rather than ranking
  // named third-party products, so the reasoning that makes /compare/* ineligible
  // does not apply.
  {
    slug: LEARN_HUB_SLUG,
    path: LEARN_HUB_PATH,
    category: ContentCategory.GUIDE,
    adEligibility: AdEligibility.ELIGIBLE,
    feedEligibility: FeedEligibility.PUBLISHABLE,
    structuredDataType: StructuredDataType.WEB_PAGE,
    relatedSlugs: ['features', 'how-it-works', 'supported-models'],
    reviewDate: LEARN_REVIEW_DATE,
  },
  ...LEARN_TOPIC_ORDER.map((topic): PublishedContentConfig => ({
    slug: getLearnTopicSlug(topic),
    path: getLearnTopicPath(topic),
    category: ContentCategory.GUIDE,
    adEligibility: AdEligibility.ELIGIBLE,
    feedEligibility: FeedEligibility.PUBLISHABLE,
    structuredDataType: StructuredDataType.TECH_ARTICLE,
    relatedSlugs: [LEARN_HUB_SLUG, 'features', 'how-it-works'],
    reviewDate: LEARN_REVIEW_DATE,
  })),
  // The /integrations cluster: one hub plus one page per connector, fanned from
  // the order array (ADR-084). Ad-INELIGIBLE — the reasoning on /compare/*
  // applies verbatim: a page whose job is a checkable claim about a named
  // third-party connector does not also carry ad inventory.
  {
    slug: INTEGRATIONS_HUB_SLUG,
    path: INTEGRATIONS_HUB_PATH,
    category: ContentCategory.WORKSPACE,
    adEligibility: AdEligibility.INELIGIBLE,
    feedEligibility: FeedEligibility.PUBLISHABLE,
    structuredDataType: StructuredDataType.WEB_PAGE,
    relatedSlugs: ['features', 'use-cases', 'pricing'],
    reviewDate: INTEGRATIONS_REVIEW_DATE,
  },
  ...INTEGRATION_TOPIC_ORDER.map((topic): PublishedContentConfig => ({
    slug: getIntegrationSlug(topic),
    path: getIntegrationPath(topic),
    category: ContentCategory.WORKSPACE,
    adEligibility: AdEligibility.INELIGIBLE,
    feedEligibility: FeedEligibility.PUBLISHABLE,
    structuredDataType: StructuredDataType.FAQ_PAGE,
    relatedSlugs: [INTEGRATIONS_HUB_SLUG, 'features', 'use-cases'],
    reviewDate: INTEGRATIONS_REVIEW_DATE,
  })),
  // The /models cluster: one hub plus one page per provider family, fanned
  // from the order array (ADR-084). Ad-INELIGIBLE — same reasoning as
  // /compare/* and /integrations/*: a page whose job is a checkable claim
  // about a named third-party model provider does not also carry ad
  // inventory (§8.2). PUBLISHABLE feed eligibility: evergreen editorial
  // content with genuine publication semantics, like /learn and
  // /integrations. AWS Bedrock has no page (F2/§6); Qwen/Kimi/GLM have no
  // `ConnectorProvider` member and are refused (F6/§6).
  {
    slug: MODELS_HUB_SLUG,
    path: MODELS_HUB_PATH,
    category: ContentCategory.PROVIDERS,
    adEligibility: AdEligibility.INELIGIBLE,
    feedEligibility: FeedEligibility.PUBLISHABLE,
    structuredDataType: StructuredDataType.WEB_PAGE,
    relatedSlugs: ['supported-models', 'pricing', LEARN_HUB_SLUG],
    reviewDate: MODELS_REVIEW_DATE,
  },
  ...MODEL_PROVIDER_ORDER.map((provider): PublishedContentConfig => ({
    slug: getModelProviderSlug(provider),
    path: getModelProviderPath(provider),
    category: ContentCategory.PROVIDERS,
    adEligibility: AdEligibility.INELIGIBLE,
    feedEligibility: FeedEligibility.PUBLISHABLE,
    structuredDataType: StructuredDataType.FAQ_PAGE,
    relatedSlugs: [MODELS_HUB_SLUG, 'pricing', 'supported-models'],
    reviewDate: MODELS_REVIEW_DATE,
  })),
  ...COMPARISON_RIVAL_ORDER.map((rival): PublishedContentConfig => ({
    slug: COMPARISON_SLUG_BY_RIVAL[rival],
    path: COMPARISON_PATH_BY_RIVAL[rival],
    category: ContentCategory.COMPARISON,
    adEligibility: AdEligibility.INELIGIBLE,
    feedEligibility: FeedEligibility.PUBLISHABLE,
    structuredDataType: StructuredDataType.FAQ_PAGE,
    relatedSlugs: ['compare', 'features', 'pricing'],
    reviewDate: COMPARISON_REVIEW_DATE,
  })),
  // The /compare/models cluster: one hub plus one page per provider-family
  // pair, fanned from the order array (ADR-084). Was planned as
  // `/compare/models/gpt-vs-claude` (model A vs model B) — §8.2 of the SEO
  // content architecture doc rejects that shape: a page comparing two
  // products ClawAI sells neither of, with benchmarks refused (§6),
  // substantiates nothing under EU comparative-advertising law. Every page
  // here instead explains how ClawAI's OWN router chooses between two named
  // families for a given request — a substantiable claim about our own
  // behaviour, never a ranking between the two. Capped at family level (not
  // individual models) and at six pairs, not the full C(5,2)=10 cloud-family
  // matrix or C(16,2)=120 model matrix §8.4 warns nothing bounds — reasoning
  // recorded in `model-family-pair.enum.ts` and
  // `docs/05-frontend/seo-content-architecture.md` §9.1. Ad-INELIGIBLE and
  // PUBLISHABLE feed eligibility, same reasoning as `/compare/*` above and
  // `/model-fit/*`: a page whose job is a fair, checkable claim about a
  // named third party does not also carry ad inventory.
  {
    slug: COMPARE_MODELS_HUB_SLUG,
    path: COMPARE_MODELS_HUB_PATH,
    category: ContentCategory.MODEL_ROUTING,
    adEligibility: AdEligibility.INELIGIBLE,
    feedEligibility: FeedEligibility.PUBLISHABLE,
    structuredDataType: StructuredDataType.WEB_PAGE,
    relatedSlugs: ['compare', MODEL_FIT_HUB_SLUG, MODELS_HUB_SLUG, 'pricing'],
    reviewDate: COMPARE_MODELS_REVIEW_DATE,
  },
  ...MODEL_FAMILY_PAIR_ORDER.map((pair): PublishedContentConfig => ({
    slug: getModelFamilyPairSlug(pair),
    path: getModelFamilyPairPath(pair),
    category: ContentCategory.MODEL_ROUTING,
    adEligibility: AdEligibility.INELIGIBLE,
    feedEligibility: FeedEligibility.PUBLISHABLE,
    structuredDataType: StructuredDataType.FAQ_PAGE,
    relatedSlugs: [COMPARE_MODELS_HUB_SLUG, MODEL_FIT_HUB_SLUG, MODELS_HUB_SLUG, 'pricing'],
    reviewDate: COMPARE_MODELS_REVIEW_DATE,
  })),
  // The /model-fit cluster: one hub plus one page per task, fanned from the
  // order array (ADR-084). Was planned as `/models/for/*` ("Choosing a model
  // for coding" — §8.2 of the SEO content architecture doc, reframed away
  // from "best AI model for X" since that superlative is unsubstantiable by
  // construction); `/models/for/*` collides with the `/models` entry in
  // `PRIVATE_ROUTE_PREFIXES` (prefix-matched, so `/models-for/*` collides
  // too), the same reason the model-providers cluster moved off `/models`
  // itself. Lives at `/model-fit` instead — see the note in
  // `model-fit.constants.ts`. Ad-INELIGIBLE per §8.2's explicit listing of
  // `/models/for/*` alongside `/models/*` — a page whose job is a checkable,
  // non-superlative claim about model fit does not also carry ad inventory.
  // PUBLISHABLE feed eligibility: evergreen editorial content, like /learn
  // and /model-providers.
  {
    slug: MODEL_FIT_HUB_SLUG,
    path: MODEL_FIT_HUB_PATH,
    category: ContentCategory.MODEL_ROUTING,
    adEligibility: AdEligibility.INELIGIBLE,
    feedEligibility: FeedEligibility.PUBLISHABLE,
    structuredDataType: StructuredDataType.WEB_PAGE,
    relatedSlugs: [MODELS_HUB_SLUG, 'pricing', LEARN_HUB_SLUG],
    reviewDate: MODEL_FIT_REVIEW_DATE,
  },
  ...MODEL_FIT_TASK_ORDER.map((task): PublishedContentConfig => ({
    slug: getModelFitTaskSlug(task),
    path: getModelFitTaskPath(task),
    category: ContentCategory.MODEL_ROUTING,
    adEligibility: AdEligibility.INELIGIBLE,
    feedEligibility: FeedEligibility.PUBLISHABLE,
    structuredDataType: StructuredDataType.FAQ_PAGE,
    relatedSlugs: [MODEL_FIT_HUB_SLUG, MODELS_HUB_SLUG, 'pricing'],
    reviewDate: MODEL_FIT_REVIEW_DATE,
  })),
  // The 7 new `/use-cases/<task>` children (ADR-084, fanned from the order
  // array). The pre-existing `use-cases` hub entry above is UNCHANGED — same
  // URL, same PUBLISHED/REVIEWED/INDEXABLE status (F4 of the SEO content
  // architecture doc: no redirect, no lost equity). Ad-ELIGIBLE per §8.2's
  // explicit listing of `/use-cases/*` as one of the eligible clusters
  // (unlike `/model-fit/*`, which names and evaluates models and is
  // INELIGIBLE). PUBLISHABLE feed eligibility, matching /learn and
  // /model-fit: evergreen editorial content with genuine publication
  // semantics.
  ...USE_CASES_TASK_ORDER.map((task): PublishedContentConfig => ({
    slug: getUseCaseTaskSlug(task),
    path: getUseCaseTaskPath(task),
    category: ContentCategory.USE_CASES,
    adEligibility: AdEligibility.ELIGIBLE,
    feedEligibility: FeedEligibility.PUBLISHABLE,
    structuredDataType: StructuredDataType.FAQ_PAGE,
    relatedSlugs: ['use-cases', 'features', 'pricing'],
    reviewDate: USE_CASES_REVIEW_DATE,
  })),
  // The 6 new `/features/<capability>` children (ADR-084, fanned from the
  // order array). The pre-existing `features` hub entry above is UNCHANGED —
  // same URL, same PUBLISHED/REVIEWED/INDEXABLE status (F4 of the SEO content
  // architecture doc: no redirect, no lost equity). Ad-ELIGIBLE per §8.2's
  // explicit listing of `/features/*` as an eligible cluster. PUBLISHABLE feed
  // eligibility, matching /learn, /model-fit and /use-cases: evergreen
  // editorial content with genuine publication semantics.
  ...FEATURES_CAPABILITY_ORDER.map((capability): PublishedContentConfig => ({
    slug: getFeatureCapabilitySlug(capability),
    path: getFeatureCapabilityPath(capability),
    category: ContentCategory.FEATURES,
    adEligibility: AdEligibility.ELIGIBLE,
    feedEligibility: FeedEligibility.PUBLISHABLE,
    structuredDataType: StructuredDataType.FAQ_PAGE,
    relatedSlugs: ['features', 'use-cases', 'pricing'],
    reviewDate: getFeatureCapabilityReviewDate(capability),
  })),
  // The /prompts cluster: one hub plus one page per topic, fanned from the
  // order array (ADR-084). Unlike every other cluster, this one is not
  // primarily about ClawAI's own capabilities — it is genuine prompt-writing
  // education, informational intent like /learn rather than commercial.
  // Ad-ELIGIBLE, same call as /learn: these pages explain a technique and
  // name no specific third-party AI product, so the reasoning that makes
  // /model-fit/* and /compare/* ineligible does not apply here. PUBLISHABLE
  // feed eligibility, matching /learn: evergreen editorial content with
  // genuine publication semantics.
  {
    slug: PROMPTS_HUB_SLUG,
    path: PROMPTS_HUB_PATH,
    category: ContentCategory.GUIDE,
    adEligibility: AdEligibility.ELIGIBLE,
    feedEligibility: FeedEligibility.PUBLISHABLE,
    structuredDataType: StructuredDataType.WEB_PAGE,
    relatedSlugs: [LEARN_HUB_SLUG, MODEL_FIT_HUB_SLUG, 'features'],
    reviewDate: PROMPTS_REVIEW_DATE,
  },
  ...PROMPT_GUIDE_TOPIC_ORDER.map((topic): PublishedContentConfig => ({
    slug: getPromptGuideTopicSlug(topic),
    path: getPromptGuideTopicPath(topic),
    category: ContentCategory.GUIDE,
    adEligibility: AdEligibility.ELIGIBLE,
    feedEligibility: FeedEligibility.PUBLISHABLE,
    structuredDataType: StructuredDataType.FAQ_PAGE,
    relatedSlugs: [PROMPTS_HUB_SLUG, LEARN_HUB_SLUG, 'pricing'],
    reviewDate: PROMPTS_REVIEW_DATE,
  })),
];

// Retired: `guides`, `guides/getting-started`, `guides/provider-routing`,
// `guides/privacy-first-ai` (superseded by the shipped `/learn` GUIDE hub) and
// `workspace-connectors` (superseded by the shipped `/integrations` WORKSPACE
// hub) — see `docs/05-frontend/seo-content-architecture.md` F1/D4. A PLANNED
// slug describing a hub that now has a real, different URL scheme is a second,
// contradictory roadmap, not a placeholder worth keeping.
const PLANNED_CONTENT_CONFIGS = [
  ['multi-provider-ai', ContentCategory.MULTI_PROVIDER],
  ['model-routing', ContentCategory.MODEL_ROUTING],
  ['advanced-orchestration', ContentCategory.ORCHESTRATION],
  ['memory-and-context', ContentCategory.MEMORY_CONTEXT],
  ['rag-and-files', ContentCategory.RAG_FILES],
  ['desktop-agent', ContentCategory.DESKTOP_AGENT],
  ['self-hosting', ContentCategory.SELF_HOSTING],
  ['ai-safety', ContentCategory.AI_SAFETY],
  ['observability', ContentCategory.OBSERVABILITY],
  ['supported-providers', ContentCategory.PROVIDERS],
] as const;

function buildLocalizedMetadata(
  slug: string,
  reviewDate: string,
): Record<Locale, LocalizedContentMetadata> {
  return Object.values(Locale).reduce(
    (metadataByLocale, locale) => {
      // Resolved through the registry rather than indexed directly, so a
      // cluster can ship its SEO copy beside its body copy instead of growing
      // one exhaustive god-file past 10,000 lines. See
      // public-page-seo-registry.constants.ts.
      const seo = resolvePublicPageSeo(locale, slug);
      if (seo === undefined) {
        throw new Error(`No SEO copy registered for slug "${slug}" in locale "${locale}"`);
      }
      metadataByLocale[locale] = {
        title: seo.title,
        description: seo.description,
        keywords: seo.keywords,
        lastReviewed: reviewDate,
        reviewStatus: ContentReviewStatus.REVIEWED,
        indexability: Indexability.INDEXABLE,
      };
      return metadataByLocale;
    },
    {} as Record<Locale, LocalizedContentMetadata>,
  );
}

const PUBLISHED_DEFINITIONS: ReadonlyArray<PublicContentDefinition> = PUBLISHED_CONTENT_CONFIGS.map(
  (config): PublicContentDefinition => ({
    slug: config.slug,
    category: config.category,
    path: config.path,
    status: ContentLifecycleStatus.PUBLISHED,
    adEligibility: config.adEligibility,
    feedEligibility: config.feedEligibility,
    structuredDataType: config.structuredDataType,
    relatedSlugs: config.relatedSlugs,
    locales: buildLocalizedMetadata(config.slug, config.reviewDate ?? REVIEW_DATE),
  }),
);

const PLANNED_DEFINITIONS: ReadonlyArray<PublicContentDefinition> = PLANNED_CONTENT_CONFIGS.map(
  ([slug, category]): PublicContentDefinition => ({
    slug,
    category,
    path: `/${slug}`,
    status: ContentLifecycleStatus.PLANNED,
    adEligibility: AdEligibility.INELIGIBLE,
    feedEligibility: FeedEligibility.NOT_PUBLISHABLE,
    structuredDataType: StructuredDataType.NONE,
    relatedSlugs: [],
    locales: {},
  }),
);

/**
 * Canonical public-discovery authority. Navigation, metadata, sitemaps, RSS,
 * robots decisions and audits derive from this logical, locale-aware registry.
 */
export const PUBLIC_CONTENT_DEFINITIONS: ReadonlyArray<PublicContentDefinition> = [
  ...PUBLISHED_DEFINITIONS,
  ...PLANNED_DEFINITIONS,
];

/**
 * Compatibility projection for older consumers. New code should prefer
 * `PUBLIC_CONTENT_DEFINITIONS` and the locale-aware registry utilities.
 */
export const CONTENT_REGISTRY: ReadonlyArray<ContentRegistryEntry> =
  PUBLIC_CONTENT_DEFINITIONS.flatMap((definition) => {
    const localizedEntries = Object.entries(definition.locales).map(
      ([locale, metadata]): ContentRegistryEntry => ({
        slug: definition.slug,
        locale: locale as Locale,
        status: definition.status,
        title: metadata.title,
        description: metadata.description,
        keywords: metadata.keywords,
        category: definition.category,
        canonicalPath: definition.path,
        lastReviewed: metadata.lastReviewed,
        indexability: metadata.indexability,
        adEligibility: definition.adEligibility,
        reviewStatus: metadata.reviewStatus,
        relatedSlugs: definition.relatedSlugs,
        structuredDataType: definition.structuredDataType,
      }),
    );

    if (localizedEntries.length > 0) {
      return localizedEntries;
    }

    return [
      {
        slug: definition.slug,
        locale: Locale.EN,
        status: definition.status,
        title: '',
        description: '',
        keywords: [],
        category: definition.category,
        canonicalPath: definition.path,
        lastReviewed: '',
        indexability: Indexability.NOINDEX,
        adEligibility: AdEligibility.INELIGIBLE,
        reviewStatus: ContentReviewStatus.PENDING_REVIEW,
        relatedSlugs: definition.relatedSlugs,
        structuredDataType: definition.structuredDataType,
      },
    ];
  });
