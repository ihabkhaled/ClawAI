import type {
  RuntimeProtocolDescriptor,
  RuntimeProtocolStartDescriptor,
} from '../types/runtime-protocol.types';

const RUNTIME_PROTOCOL_FEATURES = Object.freeze({
  capabilityManifest: true,
  orderedRunEvents: true,
  toolExecution: true,
});

// Optional Runtime V2 run-start fields this server accepts. Old clients never send them.
const RUNTIME_PROTOCOL_START_FIELDS = Object.freeze({
  clientIntent: true,
  readOnly: true,
  research: true,
  routingMode: true,
  workspaceContext: true,
});

const RUNTIME_PROTOCOL_LIMITS = Object.freeze({
  maxActiveRuns: 8,
  maxEventBytes: 1_048_576,
});

/**
 * What every client gets. Released extensions parse this answer strictly: one unknown key makes them
 * reject all of it and fall back to the old chat engine, so a new key is only sent to a client that asks.
 */
export const RUNTIME_PROTOCOL_DESCRIPTOR: RuntimeProtocolDescriptor = Object.freeze({
  features: RUNTIME_PROTOCOL_FEATURES,
  limits: RUNTIME_PROTOCOL_LIMITS,
  preferred: '2.0',
  transports: Object.freeze(['sse'] as const),
  versions: Object.freeze(['2.0', '1.0'] as const),
});

/** The answer to `?include=start-fields`. */
export const RUNTIME_PROTOCOL_START_DESCRIPTOR: RuntimeProtocolStartDescriptor = Object.freeze({
  ...RUNTIME_PROTOCOL_DESCRIPTOR,
  startFields: RUNTIME_PROTOCOL_START_FIELDS,
});

export const RUNTIME_PROTOCOL_INCLUDE_START_FIELDS = 'start-fields';
