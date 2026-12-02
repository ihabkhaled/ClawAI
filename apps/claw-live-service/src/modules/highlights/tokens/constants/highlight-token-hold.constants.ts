/** The columns of one hold row the meter reads. */
export const HIGHLIGHT_TOKEN_HOLD_SELECT = {
  id: true,
  jobId: true,
  userId: true,
  holdKey: true,
  requestId: true,
  state: true,
  generation: true,
  estimatedTokens: true,
  heldTokens: true,
  inputTokens: true,
  outputTokens: true,
  createdAt: true,
} as const;
