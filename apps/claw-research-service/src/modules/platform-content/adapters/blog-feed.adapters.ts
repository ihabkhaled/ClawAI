import type { PlatformContentAdapter } from '../types/platform-content.types';
import { ApplePodcastsAdapter } from './blog-apple-podcasts.adapter';
import { ArticleJsonLdAdapter } from './blog-article-jsonld.adapter';
import { BloggerAdapter } from './blog-blogger.adapter';
import { MediumAdapter } from './blog-medium.adapter';
import { PodcastRssAdapter } from './blog-podcast-rss.adapter';
import { SubstackAdapter } from './blog-substack.adapter';
import { TumblrAdapter } from './blog-tumblr.adapter';
import { WordpressAdapter } from './blog-wordpress.adapter';

/**
 * Blogs, newsletters, podcasts and a short list of news hosts: public feeds and APIs only, never a paywall.
 * Hosts with a `*.` prefix are per-publication hosts and need wildcard support in the fetch layer.
 */
export const BLOG_FEED_ADAPTERS: readonly PlatformContentAdapter[] = [
  new MediumAdapter(),
  new SubstackAdapter(),
  new TumblrAdapter(),
  new WordpressAdapter(),
  new BloggerAdapter(),
  new ApplePodcastsAdapter(),
  new PodcastRssAdapter(),
  new ArticleJsonLdAdapter(),
];
