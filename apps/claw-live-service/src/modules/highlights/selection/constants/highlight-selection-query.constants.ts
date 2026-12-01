export const HIGHLIGHT_CANDIDATE_ROW_SELECT = {
  id: true,
  candidateKey: true,
  startMs: true,
  endMs: true,
  category: true,
  reason: true,
  evidence: true,
  localScore: true,
  details: true,
} as const;

export const HIGHLIGHT_SPEECH_SELECT = {
  startMs: true,
  endMs: true,
  text: true,
  pauses: true,
  wordStops: true,
} as const;
