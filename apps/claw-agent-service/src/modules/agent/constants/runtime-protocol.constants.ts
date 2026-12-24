import type { RuntimeProtocolDescriptor } from '../types/runtime-protocol.types';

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

export const RUNTIME_PROTOCOL_DESCRIPTOR: RuntimeProtocolDescriptor = Object.freeze({
  features: RUNTIME_PROTOCOL_FEATURES,
  limits: RUNTIME_PROTOCOL_LIMITS,
  preferred: '2.0',
  startFields: RUNTIME_PROTOCOL_START_FIELDS,
  transports: Object.freeze(['sse'] as const),
  versions: Object.freeze(['2.0', '1.0'] as const),
});
