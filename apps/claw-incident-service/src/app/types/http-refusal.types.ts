export type HttpRefusal = {
  status: number;
  body: object;
  /** Sent as the `Retry-After` header. */
  retryAfterSeconds?: number;
};
