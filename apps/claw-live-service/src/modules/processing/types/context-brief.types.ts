export type ContextSectionLabels = {
  topic: string;
  background: string;
  terms: string;
  facts: string;
  sources: string;
  keywords: string;
};

export type ContextTerm = { term: string; text: string };

export type ContextFact = { text: string; sources: number[] };

export type ContextBriefContent = {
  topic: string;
  context: string;
  explanation: ContextTerm[];
  facts: ContextFact[];
};

/** One web page read for the context. A URL never reaches a prompt, only its host. */
export type ContextSource = { title: string; host: string; excerpt: string };

export type ContextQueryPlan = { queries: string[] };

/** What the context card is written from. */
export type ContextWriteInput = {
  language: string;
  title: string;
  cards: string;
  keywords: string[];
  sources: ContextSource[];
};

export type ContextResearchRequest = {
  queries: string[];
  depth: number;
  languages: string[];
  requestId: string;
};
