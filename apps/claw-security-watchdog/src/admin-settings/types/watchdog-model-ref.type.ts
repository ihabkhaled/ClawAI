/**
 * A single model choice: an existing connector plus the model it serves.
 * Mirrors the `{ connector, model }` shape routing-service and live-service
 * already use for admin-picked model chains (`PlatformModelEntry`,
 * `AssistantModelCandidate`) — this is not a new concept, just the same
 * reference shape applied to the watchdog's own roles.
 */
export type WatchdogModelRef = {
  /** Connector id/name — e.g. "OLLAMA_CLOUD" (default), "OLLAMA", "LLAMACPP", "OPENAI", or any other configured connector. */
  connector: string;
  /** Model alias/key as the connector knows it. */
  model: string;
};
