export type RuntimeProtocolVersion = '2.0' | '1.0';
export type RuntimeProtocolTransport = 'sse';

export interface RuntimeProtocolFeatures {
  readonly capabilityManifest: boolean;
  readonly orderedRunEvents: boolean;
  readonly toolExecution: boolean;
}

export interface RuntimeProtocolStartFields {
  readonly approvalCards: boolean;
  readonly chatTurn: boolean;
  readonly clientIntent: boolean;
  readonly emptyReadOnlyCatalog: boolean;
  readonly longPrompt: boolean;
  readonly outsideReading: boolean;
  readonly readOnly: boolean;
  readonly research: boolean;
  readonly routingMode: boolean;
  readonly workspaceContext: boolean;
}

export interface RuntimeProtocolLimits {
  readonly maxActiveRuns: number;
  readonly maxEventBytes: number;
}

export interface RuntimeProtocolDescriptor {
  readonly features: RuntimeProtocolFeatures;
  readonly limits: RuntimeProtocolLimits;
  readonly preferred: RuntimeProtocolVersion;
  readonly transports: readonly RuntimeProtocolTransport[];
  readonly versions: readonly RuntimeProtocolVersion[];
}

/** Sent only to a client that asks for it: older clients reject a key they do not know. */
export interface RuntimeProtocolStartDescriptor extends RuntimeProtocolDescriptor {
  readonly startFields: RuntimeProtocolStartFields;
}
