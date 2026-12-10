export enum OAuthTokenFailureKind {
  /** The provider says the grant is dead (invalid_grant): only a new sign-in helps. */
  REJECTED = 'REJECTED',
  /** Anything else: unreachable, refused by the egress guard, or an answer we cannot use. */
  UNAVAILABLE = 'UNAVAILABLE',
}
