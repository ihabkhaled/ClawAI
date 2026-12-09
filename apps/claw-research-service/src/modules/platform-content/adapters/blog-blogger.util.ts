import { asArray, asRecord, asString } from './blog-fetch.util';

export const APEX = 'blogspot.com';
/** Per-blog hosts: a wildcard the lead's fetch layer must honour (see the report). */
export const BLOGGER_HOST_RULE = '*.blogspot.com';
export const RESERVED: ReadonlySet<string> = new Set(['www', 'draft', 'beta']);
export const YEAR_MONTH = /^\d{4}$|^\d{2}$/u;
export const SLUG_FILE = /^([\w.~-]{1,200})\.html$/u;

export function cleanText(node: unknown): string | undefined {
  return asString(asRecord(node)?.['$t']);
}

export function alternateHref(entry: Record<string, unknown> | undefined): string | undefined {
  const link = asArray(entry?.['link'])
    .map(asRecord)
    .find((candidate) => candidate?.['rel'] === 'alternate');
  return asString(link?.['href']);
}
