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
  // A read-only run may send `toolDefinitions: []`. A client sends an empty catalog only when told this.
  emptyReadOnlyCatalog: true,
  // A run's `prompt` takes as much text as a chat message does (chat-service `RUNTIME_V2_PROMPT_CHARS`).
  longPrompt: true,
  // A run may send `outsideReading: true`: the client asks before later changes, so links and large files are read.
  outsideReading: true,
  // A read-only run sent with `chatTurn: true` gets what chat gives a turn: connected apps, files, media.
  chatTurn: true,
  // A chat question may send `approvalCards: true`: a change in a connected app then asks on a card.
  approvalCards: true,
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
