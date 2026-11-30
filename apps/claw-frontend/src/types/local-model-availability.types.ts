/** `GET /chat-messages/model-access/local`: what runs on this server, as the send checks see it. */
export type LocalModelsAvailability = {
  /** Routing's own rule for privacy-first: an installed Ollama model that stays on this server. */
  privacyFirstAvailable: boolean;
  /** Spelled as a send takes them (`local-ollama` / `local-llamacpp`). The plan is not applied. */
  models: Array<{ provider: string; model: string }>;
};

export type UseLocalModelAvailabilityResult = {
  availability: LocalModelsAvailability | null;
  isLoading: boolean;
};
