/**
 * The calls one search makes: how many results to ask each for, the page or offset to send, and how many pages the
 * vendor bills for it (more than one when a single call names several pages).
 */
export type GenericCallPlan = Array<{
  count: number;
  pageValue: number | null;
  billedPages: number;
}>;

/** One request of the GENERIC_HTTP adapter, ready to send. The URL may hold the key: never log it. */
export type GenericCall = {
  method: 'GET' | 'POST';
  url: URL;
  headers: Record<string, string>;
  body: string | null;
};

/** The few fields of a result the mapping names, before they are checked. */
export type GenericRawRow = {
  url: unknown;
  title: unknown;
  snippet: unknown;
  publishedAt: unknown;
};

/** A result row as it is kept: text cut to a size, no control characters, an http(s) address without a login. */
export type GenericRow = {
  url: string;
  title: string | undefined;
  snippet: string | undefined;
  publishedAt: string | undefined;
};
