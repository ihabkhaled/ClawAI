import { z } from 'zod';

import {
  GENERIC_DATE_MAX_CHARS,
  GENERIC_SNIPPET_MAX_CHARS,
  GENERIC_TITLE_MAX_CHARS,
  GENERIC_URL_MAX_CHARS,
} from '../constants/generic-http.constants';
import { readGenericPath } from './generic-http-path.utility';
import { usableRows } from './provider-reply.utility';
import type { GenericHttpMapping } from '../schemas/generic-http-mapping.schema';
import type { GenericRawRow, GenericRow } from '../types/generic-http.types';

/** Text with its control characters (except line breaks and tabs) removed, trimmed and cut to `max`. */
function cleanText(max: number): z.ZodType<string | undefined> {
  return z
    .string()
    .transform((text) => {
      const kept = [...text]
        .filter((char) => {
          const code = char.codePointAt(0) ?? 0;
          return code === 9 || code === 10 || code === 13 || (code >= 32 && code !== 127);
        })
        .join('')
        .trim();
      return kept.length > max ? kept.slice(0, max) : kept;
    })
    .transform((text) => (text.length === 0 ? undefined : text))
    .optional()
    .catch(undefined);
}

const address = z
  .string()
  .max(GENERIC_URL_MAX_CHARS)
  .refine((value) => {
    try {
      const url = new URL(value);
      return (
        (url.protocol === 'http:' || url.protocol === 'https:') &&
        url.username === '' &&
        url.password === ''
      );
    } catch {
      return false;
    }
  });

const rowSchema = z.object({
  url: address,
  title: cleanText(GENERIC_TITLE_MAX_CHARS),
  snippet: cleanText(GENERIC_SNIPPET_MAX_CHARS),
  publishedAt: cleanText(GENERIC_DATE_MAX_CHARS),
});

/** The list of results in a reply, or null when the mapping's path does not lead to a list. */
export function genericItems(body: unknown, mapping: GenericHttpMapping): unknown[] | null {
  const items = readGenericPath(body, mapping.response.itemsPath);
  return Array.isArray(items) ? (items as unknown[]) : null;
}

/** The rows of a reply the mapping can read; a row with no usable address is left out. */
export function genericRows(items: readonly unknown[], mapping: GenericHttpMapping): GenericRow[] {
  const { fields } = mapping.response;
  const picked = items.map((item): GenericRawRow => ({
    url: readGenericPath(item, fields.url),
    title: readGenericPath(item, fields.title),
    snippet: fields.snippet === undefined ? undefined : readGenericPath(item, fields.snippet),
    publishedAt:
      fields.publishedAt === undefined ? undefined : readGenericPath(item, fields.publishedAt),
  }));
  return usableRows(picked, rowSchema);
}
