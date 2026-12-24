/** Why a linked recording was not transcribed. Mirrors chat-service's MediaTranscriptRefusal. */
export enum MediaTranscriptRefusal {
  NO_CREDIT = 'NO_CREDIT',
  CREDIT_CHECK_UNAVAILABLE = 'CREDIT_CHECK_UNAVAILABLE',
  PLAN_LIMIT = 'PROVIDER_COST_BUDGET_EXCEEDED',
}
