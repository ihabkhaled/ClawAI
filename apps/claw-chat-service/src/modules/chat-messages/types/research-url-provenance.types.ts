/** Where a fetchable address may come from. Nothing a model wrote on its own is in any of these. */
export type ResearchUrlProvenance = {
  /** Texts the user wrote: this message and their earlier ones. */
  typedTexts: readonly string[];
  /** Addresses a search returned or a page that was read, from stored research and web tool results. */
  readUrls: readonly string[];
  /** The platform's own configured public site; every page of it is allowed. */
  siteUrl?: string;
};

/** What an earlier conversation proves: the user's texts and the addresses research returned. */
export type ResearchKnownAddresses = Pick<ResearchUrlProvenance, 'typedTexts' | 'readUrls'>;

/** `ResearchUrlProvenance` indexed once, so many addresses can be checked against it. */
export type ResearchAddressIndex = {
  keys: ReadonlySet<string>;
  loweredTypedTexts: readonly string[];
  siteHost: string | null;
};

/** What the tool loop holds when it decides whether a model's `web_fetch` address may be read. */
export type ToolLoopProvenanceInput = {
  wireMessages: readonly { role: string; content: string }[];
  storedMessages: readonly ResearchAddressMessage[];
  crawlPages?: readonly { url: string; content: string }[];
  siteUrl?: string;
};

/** The stored message fields that carry addresses. */
export type ResearchAddressMessage = {
  role: string;
  content: string;
  metadata?: unknown;
};
