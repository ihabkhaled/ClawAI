import type { CatalogReadAttempt, CatalogReadResult } from './catalog.types';

export type CatalogPageSignals = {
  wordpress: boolean;
  discourse: boolean;
  /** The page's own oEmbed endpoint, resolved, or null. */
  oembedUrl: string | null;
};

/** What one fetch of the product's own chain hands a reader: the body text and the page facts the chain extracted. */
export type CatalogFetched = {
  finalUrl: string;
  mimeType: string | null;
  /** XML or HTML body, whole. JSON body, possibly cut at the chain's limit. */
  body: string;
  feedUrls: string[];
  jsonLd: unknown[];
};

/** The one network door of the readers. A refusal (robots, SSRF, size, domain policy, timeout) is `null`. */
export type CatalogFetcher = (url: string) => Promise<CatalogFetched | null>;

export type CatalogReadLimits = {
  maxItems: number;
  maxChars: number;
  maxAttempts: number;
};

export type CatalogReadTarget = {
  domain: string;
  homeUrl: string;
  feedUrl: string | null;
  isForum: boolean;
};

export type CatalogReadSession = {
  fetcher: CatalogFetcher;
  limits: CatalogReadLimits;
  attempts: CatalogReadAttempt[];
};

export type CatalogReaderRun = {
  result: CatalogReadResult | null;
  attempts: CatalogReadAttempt[];
  oembedUrl: string | null;
};
