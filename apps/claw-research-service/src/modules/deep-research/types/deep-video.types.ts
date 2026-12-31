import type { DeepJobReadPage } from './deep-research.types';

/** What one paid transcript read gave: the page when it held the video's own words, and what the vendor billed. */
export type DeepVideoRead = {
  page: DeepJobReadPage | null;
  costMicroUsd: number;
  unanswered: boolean;
};
