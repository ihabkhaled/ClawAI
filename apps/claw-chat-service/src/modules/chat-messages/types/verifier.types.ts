export type VerifierCheckResult = {
  passed: boolean;
  score: number;
  issues: string[];
  suggestions: string[];
};

export type VerifyResponse = {
  messageId: string;
  threadId: string;
  /** True when the send picked Deep research: the job started, the models answer when its sources are ready. */
  deepResearch?: boolean;
  /** True when the send asked for a file: it was answered once and no lab step ran. */
  fileAnswer?: boolean;
};
