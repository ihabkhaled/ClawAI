export type RuntimeAdmissionAck = {
  requestId: string;
  planId: string | null;
  estimatedTokens: number;
  reservationId: string;
  replayed: boolean;
  adminBypass: boolean;
};

export type RuntimeAdmissionRedisReply = readonly [
  status: 'OK' | 'REPLAY' | 'CONFLICT' | 'DENIED',
  payload: string,
];

/** What the caller of an admission declares about itself. */
export type RuntimeAdmissionOptions = {
  /** chat-service publishes an AUTO run's allowed models and access mode to routing. */
  routingCarriesPlan: boolean;
};
