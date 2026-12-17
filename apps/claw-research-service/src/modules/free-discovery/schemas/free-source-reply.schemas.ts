import { z } from 'zod';

/** GDELT DOC 2.0 `artlist` JSON: only the fields used are read; an empty result has no `articles`. */
export const gdeltReplySchema = z.object({
  articles: z
    .array(
      z.object({
        url: z.string(),
        title: z.string().optional(),
        seendate: z.string().optional(),
        domain: z.string().optional(),
        language: z.string().optional(),
        sourcecountry: z.string().optional(),
      }),
    )
    .optional(),
});

/** Marginalia search JSON: `results` of `url`, `title`, `description`. */
export const marginaliaReplySchema = z.object({
  results: z
    .array(
      z.object({
        url: z.string(),
        title: z.string().optional(),
        description: z.string().optional(),
      }),
    )
    .optional(),
});

/** Common Crawl `collinfo.json`: the newest index is first. */
export const commonCrawlCollectionsSchema = z.array(
  z.object({ id: z.string(), 'cdx-api': z.string() }),
);

/** One line of a Common Crawl index reply. */
export const commonCrawlCaptureSchema = z.object({
  url: z.string(),
  timestamp: z.string().optional(),
  status: z.string().optional(),
  mime: z.string().optional(),
});

/** One data row of a Wayback CDX reply with `fl=original,timestamp`. */
export const waybackRowSchema = z.tuple([z.string(), z.string()]).rest(z.unknown());
