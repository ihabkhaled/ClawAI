/** What a model call through ModelGatewayPort came to. */
export enum HighlightModelResultKind {
  OK = 'OK',
  /** No credit or the approved cap: pause the job. */
  PAUSED = 'PAUSED',
  /** Rate limit, timeout or provider outage: retry the unit. */
  TRANSIENT = 'TRANSIENT',
  /** The reply did not match the schema, after one repair attempt. */
  INVALID_REPLY = 'INVALID_REPLY',
  /** The model may not be used (plan, price, exposure). Never substituted. */
  REFUSED = 'REFUSED',
}
