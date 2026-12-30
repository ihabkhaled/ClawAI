import type { ResearchSourceType } from '../../../generated/prisma';

/** All that is kept of a source for another job: a public address and facts about it, no text. */
export type DeepReuseEntry = {
  url: string;
  sourceType: ResearchSourceType;
  publishedAt: string | null;
  language: string | null;
  country: string | null;
};
