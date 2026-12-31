// The Decimal columns of each table: code hands plain numbers, the repository converts them.

export const DECISION_DECIMAL_FIELDS = [
  'confidence',
  'capabilityMatchScore',
  'latencyScore',
  'riskScore',
  'uncertaintyScore',
] as const;

export const REPLAY_CASE_DECIMAL_FIELDS = [
  'oldConfidence',
  'newConfidence',
  'improvementScore',
] as const;

export const MODEL_PROFILE_DECIMAL_FIELDS = [
  'successRate',
  'thumbsUpRate',
  'thumbsDownRate',
  'judgeVerifiedRate',
  'judgeRevisedRate',
  'judgeEscalatedRate',
  'averageCostEstimate',
  'fallbackSuccessRate',
  'hallucinationRiskScore',
  'calibrationTrustScore',
  'weightedSuccessScore',
  'weightedDissatisfactionScore',
  'confidenceInProfile',
  'successRateLowerBound',
  'successRateUpperBound',
] as const;

export const TOPIC_PROFILE_DECIMAL_FIELDS = [
  'successRate',
  'thumbsUpRate',
  'thumbsDownRate',
  'judgeVerifiedRate',
  'judgeEscalatedRate',
  'fallbackSuccessRate',
  'weightedSuccessScore',
  'ambiguityScore',
  'confidenceInProfile',
  'successRateLowerBound',
  'successRateUpperBound',
] as const;
