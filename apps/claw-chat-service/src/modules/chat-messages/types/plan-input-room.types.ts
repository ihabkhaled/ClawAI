/** The input tokens a plan's per-call limit leaves one prompt, and the part its optional content is shared out of. */
export type PlanInputRoom = {
  planInputTokens: number;
  planSharedTokens: number;
};
