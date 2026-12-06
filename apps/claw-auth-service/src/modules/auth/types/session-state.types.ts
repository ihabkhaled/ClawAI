/** What a signed access token cannot say about its own session. */
export type SessionState = { revoked: boolean; passwordChangeSatisfied: boolean };
