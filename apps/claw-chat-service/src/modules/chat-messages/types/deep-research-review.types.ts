import type { DeepResearchEvidence, DeepResearchReportModel } from '@claw/shared-types';

import type { DeepResearchFundedJob } from './deep-research-report-funding.types';

export type DeepResearchReviewInput = {
  job: DeepResearchFundedJob;
  evidence: DeepResearchEvidence;
  /** The finished sections. */
  report: string;
  /** Never the model that wrote them. */
  model: DeepResearchReportModel;
  excerptChars: number;
  /** The most tokens of cited text the reviewer's window holds. */
  evidenceTokens: number;
  outputTokens: number;
  words: number;
  signal: AbortSignal;
};

export type DeepResearchSecondReview = { text: string; model: string };
