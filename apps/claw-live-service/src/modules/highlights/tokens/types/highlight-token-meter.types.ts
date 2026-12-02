import type { HighlightTokenHoldState } from '../../../../generated/prisma';

export type HighlightTokenHoldRow = {
  id: string;
  jobId: string;
  userId: string;
  holdKey: string;
  requestId: string;
  state: HighlightTokenHoldState;
  generation: number;
  estimatedTokens: number;
  heldTokens: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
  createdAt: Date;
};
