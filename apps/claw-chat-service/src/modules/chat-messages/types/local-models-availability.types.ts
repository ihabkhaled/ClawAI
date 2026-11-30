/** What runs on this server right now, as the send checks see it. */
export type LocalModelsAvailability = {
  /** Routing's own rule for privacy-first: at least one Ollama model that does not forward to a hosted cloud. */
  privacyFirstAvailable: boolean;
  /** Spelled as a send takes them (`local-ollama` / `local-llamacpp`). The plan is not applied here. */
  models: Array<{ provider: string; model: string }>;
};
