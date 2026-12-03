import { z } from 'zod';

/**
 * What each search provider's answer must look like before it is believed. An ENVELOPE yields the
 * list of rows (anything else is an answer we cannot read). A ROW needs a web address; every other
 * field of the wrong type is dropped, never passed on. Unknown fields stay, for `SearchResult.raw`.
 */
const address = z.string().regex(/^https?:\/\//iu);
const text = z.string().optional().catch(undefined);
const score = z.number().optional().catch(undefined);

export const tavilyReplySchema = z
  .looseObject({ results: z.array(z.unknown()) })
  .transform((body) => body.results);

export const tavilyRowSchema = z.looseObject({
  url: address,
  title: text,
  content: text,
  published_date: text,
  score,
});

export const exaReplySchema = tavilyReplySchema;

export const exaRowSchema = z.looseObject({
  url: address,
  id: text,
  title: text,
  text,
  summary: text,
  highlights: z.array(z.string()).optional().catch(undefined),
  publishedDate: text,
  score,
});

export const searxngReplySchema = tavilyReplySchema;

export const searxngRowSchema = z.looseObject({
  url: address,
  title: text,
  content: text,
  publishedDate: text,
  score,
});

/** No `web` block is a search with no web results. */
export const braveReplySchema = z
  .looseObject({ web: z.looseObject({ results: z.array(z.unknown()).nullish() }).nullish() })
  .transform((body) => body.web?.results ?? []);

export const braveRowSchema = z.looseObject({
  url: address,
  title: text,
  description: text,
  age: text,
  page_age: text,
  profile: z.looseObject({ long_name: text }).optional().catch(undefined),
});

/** No `organic_results` is a search with no results. */
export const serpApiReplySchema = z
  .looseObject({ organic_results: z.array(z.unknown()).nullish() })
  .transform((body) => body.organic_results ?? []);

export const serpApiRowSchema = z.looseObject({
  link: address,
  position: score,
  title: text,
  snippet: text,
  date: text,
});

export const ollamaWebReplySchema = tavilyReplySchema;

export const ollamaWebRowSchema = z.looseObject({ url: address, title: text, content: text });

/** The envelope of Firecrawl is read by `firecrawlRows`. */
export const firecrawlRowSchema = z.looseObject({
  url: address,
  title: text,
  description: text,
  markdown: text,
  metadata: z.looseObject({ publishedTime: text }).optional().catch(undefined),
});
