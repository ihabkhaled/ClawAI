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

/**
 * Brave LLM Context: the passages sit in `grounding.generic[]`; each page's age sits in `sources`, keyed
 * by address, so it is joined onto its row here. No `grounding` block is a search with no results.
 */
export const braveContextReplySchema = z
  .looseObject({
    grounding: z.looseObject({ generic: z.array(z.unknown()).nullish() }).nullish(),
    sources: z.record(z.string(), z.unknown()).optional().catch(undefined),
  })
  .transform((body) => {
    const sources = new Map(Object.entries(body.sources ?? {}));
    return (body.grounding?.generic ?? []).map((row) => {
      const keyed = z.looseObject({ url: z.string() }).safeParse(row);
      return keyed.success ? { ...keyed.data, source: sources.get(keyed.data.url) } : row;
    });
  });

export const braveContextRowSchema = z.looseObject({
  url: address,
  title: text,
  snippets: z.array(z.unknown()).optional().catch(undefined),
  source: z
    .looseObject({ age: z.array(z.unknown()).optional().catch(undefined) })
    .optional()
    .catch(undefined),
});

/** No result list (`organic_results` for Google, `video_results` for YouTube, ...) is a search with no results. */
export const serpApiReplySchemaFor = (resultsKey: string): z.ZodType<unknown[]> =>
  z
    .looseObject({ [resultsKey]: z.array(z.unknown()).nullish() })
    .transform(
      (body): unknown[] =>
        (Object.entries(body).find(([key]) => key === resultsKey)?.[1] as unknown[]) ?? [],
    );

export const serpApiRowSchema = z.looseObject({
  link: address,
  position: score,
  title: text,
  snippet: text,
  date: text,
});

/**
 * The two free extras of a Google answer. Both are optional and read one by one, so a malformed block drops that
 * block, never the organic results. `answer_box` carries the direct answer; each `related_questions` row carries a
 * question, the snippet that answers it and the page it came from.
 */
export const serpApiExtrasSchema = z.looseObject({
  answer_box: z.unknown().optional(),
  related_questions: z.array(z.unknown()).nullish().catch(undefined),
});

export const serpApiAnswerBoxSchema = z.looseObject({
  link: address.optional().catch(undefined),
  title: text,
  answer: text,
  result: text,
  snippet: text,
});

export const serpApiRelatedQuestionSchema = z.looseObject({
  link: address.optional().catch(undefined),
  title: text,
  question: text,
  snippet: text,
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
