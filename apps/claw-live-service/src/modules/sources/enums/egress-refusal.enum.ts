/** Why the egress guard did not connect. */
export enum EgressRefusal {
  /** The request line is not a destination the guard can check. */
  MALFORMED = 'MALFORMED',
  /** A port outside the allow-list. */
  PORT = 'PORT',
  /** The destination is, or resolves to, an address inside our network or a reserved range. */
  INTERNAL = 'INTERNAL',
  /** The name did not resolve: there is no destination to judge. */
  UNRESOLVED = 'UNRESOLVED',
}
