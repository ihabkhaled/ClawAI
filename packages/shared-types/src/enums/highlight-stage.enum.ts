/** The pipeline stages of one Highlight Studio job, in running order. */
export enum HighlightStage {
  PREFLIGHT = 'PREFLIGHT',
  ACQUIRE = 'ACQUIRE',
  SCAN = 'SCAN',
  TRANSCRIBE = 'TRANSCRIBE',
  RESEARCH = 'RESEARCH',
  OBSERVE = 'OBSERVE',
  CANDIDATES = 'CANDIDATES',
  JUDGE = 'JUDGE',
  COPY = 'COPY',
  RENDER = 'RENDER',
  FINALIZE = 'FINALIZE',
}
