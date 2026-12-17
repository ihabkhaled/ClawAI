/** What research-service answered to a start request. */
export enum DeepResearchStartKind {
  STARTED = 'started',
  CONSENT = 'consent',
  REFUSED = 'refused',
}

/** Which of the two messages of one send an id belongs to; part of the stable id's hash input. */
export enum DeepResearchIdPart {
  USER = 'user',
  ASSISTANT = 'assistant',
}
