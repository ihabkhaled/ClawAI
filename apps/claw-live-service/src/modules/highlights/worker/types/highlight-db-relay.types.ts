export interface HighlightDbRelayEndpoint {
  host: string;
  port: number;
}

export interface HighlightDbRelayOptions {
  listen: HighlightDbRelayEndpoint;
  /** The only destination the relay ever dials. */
  target: HighlightDbRelayEndpoint;
}
