export type HighlightFailedStageFact = { stage: string; errorCode: string | null };
export type HighlightFailedUnitFact = { stage: string; unitKey: string; errorCode: string | null };
export type HighlightPickFact = { position: number; provider: string; model: string };
