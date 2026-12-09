import { asArray, asRecord, asString } from './blog-fetch.util';

export type JsonLdArticle = {
  headline?: string;
  author?: string;
  datePublished?: string;
  articleBody?: string;
  description?: string;
  image?: string;
};

export type OgTags = {
  title?: string;
  description?: string;
  image?: string;
  author?: string;
  published?: string;
};

const SCRIPT_OPEN = '<script';
const SCRIPT_CLOSE = '</script>';
const MAX_SCRIPTS = 20;
const ARTICLE_TYPE = /(?:^|[a-z])(?:article|blogposting|report)$/iu;
const META_ATTR = /\b(property|name|content)\s*=\s*"([^"]{0,4000})"/giu;

/** Contents of every `<script type="application/ld+json">`, found by index scan, bounded. */
function ldBlocks(html: string): string[] {
  const out: string[] = [];
  let at = html.indexOf(SCRIPT_OPEN);
  while (at !== -1 && out.length < MAX_SCRIPTS) {
    const tagEnd = html.indexOf('>', at);
    const end = tagEnd === -1 ? -1 : html.indexOf(SCRIPT_CLOSE, tagEnd);
    if (tagEnd === -1 || end === -1) {
      break;
    }
    if (html.slice(at, tagEnd).toLowerCase().includes('application/ld+json')) {
      out.push(html.slice(tagEnd + 1, end));
    }
    at = html.indexOf(SCRIPT_OPEN, end);
  }
  return out;
}

function flatten(node: unknown, into: Record<string, unknown>[], depth = 0): void {
  if (depth > 4) {
    return;
  }
  if (Array.isArray(node)) {
    for (const child of node) {
      flatten(child, into, depth + 1);
    }
    return;
  }
  const record = asRecord(node);
  if (record !== undefined) {
    into.push(record);
    flatten(record['@graph'], into, depth + 1);
  }
}

function isArticle(node: Record<string, unknown>): boolean {
  const type = node['@type'];
  return (Array.isArray(type) ? type : [type]).some(
    (entry) => typeof entry === 'string' && ARTICLE_TYPE.test(entry),
  );
}

function nameOf(value: unknown): string | undefined {
  const direct = asString(value);
  if (direct !== undefined) {
    return direct;
  }
  const names = asArray(value)
    .map((entry) => asString(entry) ?? asString(asRecord(entry)?.['name']))
    .filter((n): n is string => n !== undefined);
  return names.length > 0 ? names.join(', ') : asString(asRecord(value)?.['name']);
}

function imageOf(value: unknown): string | undefined {
  const first = Array.isArray(value) ? value[0] : value;
  return asString(first) ?? asString(asRecord(first)?.['url']);
}

/** The first schema.org article in the page's JSON-LD, or null. A block that is not JSON is skipped. */
export function parseJsonLdArticle(html: string): JsonLdArticle | null {
  for (const block of ldBlocks(html)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(block);
    } catch {
      continue;
    }
    const nodes: Record<string, unknown>[] = [];
    flatten(parsed, nodes);
    const article = nodes.find(isArticle);
    if (article !== undefined) {
      return {
        headline: asString(article['headline']) ?? asString(article['name']),
        author: nameOf(article['author']),
        datePublished: asString(article['datePublished']),
        articleBody: asString(article['articleBody']),
        description: asString(article['description']),
        image: imageOf(article['image']),
      };
    }
  }
  return null;
}

/** Open Graph / article meta tags, read tag by tag (bounded, no nested regex). */
export function parseOgTags(html: string): OgTags {
  const tags = new Map<string, string>();
  let at = html.indexOf('<meta');
  let seen = 0;
  while (at !== -1 && seen < 400) {
    const end = html.indexOf('>', at);
    if (end === -1) {
      break;
    }
    const attrs = new Map<string, string>();
    for (const match of html.slice(at, end).matchAll(META_ATTR)) {
      attrs.set((match[1] ?? '').toLowerCase(), match[2] ?? '');
    }
    const key = (attrs.get('property') ?? attrs.get('name') ?? '').toLowerCase();
    const content = attrs.get('content');
    if (key !== '' && content !== undefined && !tags.has(key)) {
      tags.set(key, content);
    }
    at = html.indexOf('<meta', end);
    seen += 1;
  }
  return {
    title: tags.get('og:title') ?? tags.get('twitter:title'),
    description: tags.get('og:description') ?? tags.get('description'),
    image: tags.get('og:image'),
    author: tags.get('author') ?? tags.get('article:author'),
    published: tags.get('article:published_time'),
  };
}
