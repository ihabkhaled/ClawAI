import { readGenericPath } from '../../search/utilities/generic-http-path.utility';
import { replyCarriesError } from '../../search/utilities/provider-reply.utility';
import type { VendorFields } from '../schemas/vendor-read-config.schema';
import type { VendorItem, VendorReplySpec, VendorTextLimits } from '../types/vendor-read.types';

/** invariant(wire): the longest title, author handle, date and address kept from one item. */
const TITLE_MAX_CHARS = 300;
const AUTHOR_MAX_CHARS = 120;
const DATE_MAX_CHARS = 64;
const URL_MAX_CHARS = 2_048;
/** invariant(wire): a list of text parts (transcript segments, comment lines) is read up to this many parts. */
const TEXT_PARTS_MAX = 5_000;

/** Text with control characters (but not line breaks or tabs) removed, trimmed and cut to `max`; undefined when empty. */
export function cleanVendorText(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const kept = [...value]
    .filter((char) => {
      const code = char.codePointAt(0) ?? 0;
      return code === 9 || code === 10 || code === 13 || (code >= 32 && code !== 127);
    })
    .join('')
    .trim();
  if (kept.length === 0) {
    return undefined;
  }
  return kept.length > max ? kept.slice(0, max) : kept;
}

/** An http(s) address with no login in it, cut to a size; undefined otherwise. A media link is never followed here, only kept as text. */
export function cleanVendorUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > URL_MAX_CHARS) {
    return undefined;
  }
  try {
    const url = new URL(value.trim());
    const ok =
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      url.username === '' &&
      url.password === '';
    return ok ? url.href : undefined;
  } catch {
    return undefined;
  }
}

/** A text field that may be a string, a list of strings, or a list of objects holding `text`. */
function textOf(value: unknown, max: number): string | undefined {
  if (typeof value === 'string') {
    return cleanVendorText(value, max);
  }
  if (!Array.isArray(value)) {
    return undefined;
  }
  const parts: string[] = [];
  let length = 0;
  for (const part of value.slice(0, TEXT_PARTS_MAX)) {
    const text = cleanVendorText(
      typeof part === 'object' && part !== null ? (part as Record<string, unknown>)['text'] : part,
      max,
    );
    if (text !== undefined) {
      parts.push(text);
      length += text.length + 1;
      if (length >= max) {
        break;
      }
    }
  }
  return cleanVendorText(parts.join('\n'), max);
}

function dateOf(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const millis = value < 1e11 ? value * 1_000 : value;
    const date = new Date(millis);
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
  }
  return cleanVendorText(value, DATE_MAX_CHARS);
}

function authorOf(value: unknown): string | undefined {
  if (typeof value === 'object' && value !== null) {
    const record = value as Record<string, unknown>;
    return cleanVendorText(
      record['username'] ?? record['handle'] ?? record['name'],
      AUTHOR_MAX_CHARS,
    );
  }
  return cleanVendorText(value, AUTHOR_MAX_CHARS);
}

/** A link the vendor gave as a path only is completed with the row's fixed prefix; any other value is kept as it is. */
function linkOf(value: unknown, prefix: string | undefined): string | undefined {
  return prefix !== undefined &&
    typeof value === 'string' &&
    value.startsWith('/') &&
    !value.startsWith('//') &&
    !value.includes('\\')
    ? cleanVendorUrl(`${prefix}${value}`)
    : cleanVendorUrl(value);
}

function itemOf(raw: unknown, fields: VendorFields, limits: VendorTextLimits): VendorItem | null {
  const pick = (path: string | undefined): unknown =>
    path === undefined ? undefined : readGenericPath(raw, path);
  const item: VendorItem = {
    url: linkOf(pick(fields.url), fields.urlPrefix),
    title: cleanVendorText(pick(fields.title), TITLE_MAX_CHARS),
    text: textOf(pick(fields.text ?? fields.snippet), limits.textMaxChars),
    author: authorOf(pick(fields.author)),
    publishedAt: dateOf(pick(fields.publishedAt)),
  };
  return item.url === undefined && item.text === undefined ? null : item;
}

/**
 * The items of a vendor reply, as a reply is believed: only the fields the row names, each cut to a size, no
 * control characters, an http(s) link without a login. A reply whose list is missing gives nothing (null); an
 * object where a list was named is read as one item (a transcript is one object). Nothing here fetches a link.
 */
export function extractVendorItems(
  body: unknown,
  spec: VendorReplySpec,
  limits: VendorTextLimits,
): VendorItem[] | null {
  const found = readGenericPath(body, spec.itemsPath);
  let list: unknown[];
  if (Array.isArray(found)) {
    list = found;
  } else if (typeof found === 'object' && found !== null) {
    list = [found];
  } else {
    return null;
  }
  const items: VendorItem[] = [];
  for (const raw of list.slice(0, spec.maxItems * 2)) {
    const item = itemOf(raw, spec.fields, limits);
    if (item !== null) {
      items.push(item);
      if (items.length >= spec.maxItems) {
        break;
      }
    }
  }
  // An HTTP 200 that gave nothing and carries an error is a failure, never "this person posted nothing".
  return items.length === 0 && replyCarriesError(body) ? null : items;
}
