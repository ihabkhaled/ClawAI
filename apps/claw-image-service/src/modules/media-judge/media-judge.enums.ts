export enum DecisionQuestionKind {
  YES_NO = 'noul',
  CHOICE = 'choice',
  SCORE = 'score',
}

export enum DecisionOutcomeStatus {
  ANSWERED = 'ANSWERED',
  NO_ANSWER = 'NO_ANSWER',
}

export enum DecisionNoAnswerReason {
  NOT_CONFIGURED = 'NOT_CONFIGURED',
  INVALID_REQUEST = 'INVALID_REQUEST',
  TIMEOUT = 'TIMEOUT',
  PROVIDER_ERROR = 'PROVIDER_ERROR',
  SAFETY_BLOCKED = 'SAFETY_BLOCKED',
  BAD_RESPONSE = 'BAD_RESPONSE',
}
