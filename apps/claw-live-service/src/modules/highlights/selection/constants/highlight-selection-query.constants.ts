export const HIGHLIGHT_CANDIDATE_ROW_FIELDS = [
  'id',
  'candidateKey',
  'startMs',
  'endMs',
  'category',
  'reason',
  'evidence',
  'localScore',
  'details',
] as const;

export const HIGHLIGHT_SPEECH_FIELDS = ['startMs', 'endMs', 'text', 'pauses', 'wordStops'] as const;
