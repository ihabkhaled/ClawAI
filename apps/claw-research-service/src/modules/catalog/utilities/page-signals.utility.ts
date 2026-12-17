import {
  HTML_ATTR_RE,
  HTML_LINK_OPENER_RE,
  HTML_META_OPENER_RE,
} from '../../../common/constants/html-extract.constants';
import { openTags } from '../../../common/utilities/html-scan.utility';
import {
  DISCOURSE_GENERATOR_RE,
  GENERATOR_META_NAME,
  OEMBED_LINK_TYPES,
  WORDPRESS_API_REL,
  WORDPRESS_GENERATOR_RE,
} from '../constants/catalog-reader.constants';
import { resolveItemUrl } from './catalog-item.utility';
import type { CatalogPageSignals } from '../types/catalog-reader.types';

/**
 * What a home page says about how to read the site: a generator tag (WordPress, Discourse), the WordPress REST
 * `rel` link, and an oEmbed discovery link. Only attributes of `<link>` and `<meta>` tags are read, never page text.
 */
export function readPageSignals(html: string, base: string): CatalogPageSignals {
  const signals: CatalogPageSignals = { wordpress: false, discourse: false, oembedUrl: null };
  for (const { tag } of openTags(html, HTML_LINK_OPENER_RE)) {
    const rel = tag.match(HTML_ATTR_RE.rel)?.[1]?.toLowerCase() ?? '';
    const type = tag.match(HTML_ATTR_RE.type)?.[1]?.toLowerCase() ?? '';
    const href = tag.match(HTML_ATTR_RE.href)?.[1];
    if (rel === WORDPRESS_API_REL) {
      signals.wordpress = true;
    } else if (rel === 'alternate' && OEMBED_LINK_TYPES.has(type) && signals.oembedUrl === null) {
      signals.oembedUrl = resolveItemUrl(href, base);
    }
  }
  for (const { tag } of openTags(html, HTML_META_OPENER_RE)) {
    const name = tag.match(HTML_ATTR_RE.name)?.[1]?.toLowerCase();
    const content = tag.match(HTML_ATTR_RE.content)?.[1] ?? '';
    if (name === GENERATOR_META_NAME) {
      signals.wordpress = signals.wordpress || WORDPRESS_GENERATOR_RE.test(content);
      signals.discourse = signals.discourse || DISCOURSE_GENERATOR_RE.test(content);
    }
  }
  return signals;
}
