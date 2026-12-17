import {
  CATALOG_ITEM_SUMMARY_MAX_LENGTH,
  CATALOG_XML_MAX_DEPTH,
} from '../constants/catalog.constants';
import {
  OEMBED_DROPPED_ELEMENTS_RE,
  OEMBED_HTML_MAX_CHARS,
  OEMBED_JOIN,
  OEMBED_TYPES,
  OEMBED_UNCLOSED_ELEMENT_RE,
  OEMBED_VERSION,
  OEMBED_XML_ROOT,
} from '../constants/catalog-oembed.constants';
import { XML_CDATA_RE } from '../constants/catalog-reader.constants';
import { buildItem, cleanItemText } from './catalog-item.utility';
import { parseJsonOrNull } from './partial-json.utility';
import { isXmlSafeToRead } from './xml-safety.utility';
import type { CatalogFeedItem } from '../types/catalog.types';

type OembedFields = {
  type: unknown;
  version: unknown;
  title: unknown;
  authorName: unknown;
  providerName: unknown;
  html: unknown;
};

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/** The text of one XML element, found with `indexOf` only (no pattern over the body); CDATA unwrapped. */
function xmlElementText(xml: string, tag: string): string | undefined {
  const open = xml.indexOf(`<${tag}>`);
  if (open === -1) {
    return undefined;
  }
  const from = open + tag.length + 2;
  const close = xml.indexOf(`</${tag}>`, from);
  if (close === -1) {
    return undefined;
  }
  const raw = xml.slice(from, close).trim();
  return XML_CDATA_RE.exec(raw)?.[1] ?? raw;
}

function fieldsOfJson(body: string): OembedFields | null {
  const record = asRecord(parseJsonOrNull(body));
  return record === undefined
    ? null
    : {
        type: record['type'],
        version: record['version'],
        title: record['title'],
        authorName: record['author_name'],
        providerName: record['provider_name'],
        html: record['html'],
      };
}

function fieldsOfXml(body: string): OembedFields | null {
  if (
    !isXmlSafeToRead(body, body.length, CATALOG_XML_MAX_DEPTH) ||
    !body.includes(`<${OEMBED_XML_ROOT}>`)
  ) {
    return null;
  }
  return {
    type: xmlElementText(body, 'type'),
    version: xmlElementText(body, 'version'),
    title: xmlElementText(body, 'title'),
    authorName: xmlElementText(body, 'author_name'),
    providerName: xmlElementText(body, 'provider_name'),
    html: xmlElementText(body, 'html'),
  };
}

/**
 * The words inside an oEmbed `html` snippet: code, styling, frames and media are dropped with their content, the rest
 * of the markup is stripped. The snippet is never executed, never kept and never passed on as markup. Bounded input.
 */
export function oembedHtmlText(html: unknown): string | null {
  if (typeof html !== 'string') {
    return null;
  }
  const bounded = html.slice(0, OEMBED_HTML_MAX_CHARS);
  const kept = bounded
    .replaceAll(OEMBED_DROPPED_ELEMENTS_RE, ' ')
    .replace(OEMBED_UNCLOSED_ELEMENT_RE, ' ');
  return cleanItemText(kept, CATALOG_ITEM_SUMMARY_MAX_LENGTH);
}

/**
 * What an oEmbed answer says about one page, as at most one catalogue item: title, author and the words of its `html`
 * (ADR-307, the seventh protocol reader). The answer must be a JSON object or a well-formed oEmbed XML document of
 * version 1.0 and one of the four spec types; anything else yields nothing. Only title, author, provider and text are
 * read: no `url`, `thumbnail_url` or `html` markup is carried, so no address the page chose reaches a later fetch.
 * The item's address is `pageUrl`, the page the answer was found for.
 */
export function oembedItems(body: string, pageUrl: string, max: number): CatalogFeedItem[] {
  const trimmed = body.trimStart();
  const fields = trimmed.startsWith('<') ? fieldsOfXml(trimmed) : fieldsOfJson(trimmed);
  if (
    max < 1 ||
    fields === null ||
    String(fields.version) !== OEMBED_VERSION ||
    typeof fields.type !== 'string' ||
    !OEMBED_TYPES.has(fields.type)
  ) {
    return [];
  }
  const author = cleanItemText(fields.authorName, CATALOG_ITEM_SUMMARY_MAX_LENGTH);
  const provider = cleanItemText(fields.providerName, CATALOG_ITEM_SUMMARY_MAX_LENGTH);
  const summary = [author, oembedHtmlText(fields.html) ?? provider]
    .filter((part): part is string => part !== null)
    .join(OEMBED_JOIN);
  const item = buildItem({
    url: pageUrl,
    base: pageUrl,
    title: fields.title,
    summary: summary.length === 0 ? null : summary,
  });
  return item === null || (item.title === null && item.summary === null) ? [] : [item];
}
