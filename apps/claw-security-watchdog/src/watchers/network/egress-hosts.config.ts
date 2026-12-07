/**
 * Destinations a monitored (otherwise internal-only) service really calls, taken from its own source
 * (checked 2026-12-07). Only port 443 of these hostnames is allowed, only for that exact container.
 * memory, audit, client-logs and highlight-worker call no public host and have no entry.
 */
export const SERVICE_EGRESS_HOSTS: ReadonlyMap<string, readonly string[]> = new Map([
  [
    // PROVIDER_BASE_URLS, Gemini Files API, speech, and the share image-safety check.
    'claw-chat-service',
    [
      'api.openai.com',
      'generativelanguage.googleapis.com',
      'api.deepseek.com',
      'api.anthropic.com',
      'api.x.ai',
      'ollama.com',
      'vision.googleapis.com',
    ],
  ],
  // PROVIDER_DEFAULT_BASE_URLS of the router adapters.
  ['claw-routing-service', ['generativelanguage.googleapis.com', 'ollama.com']],
  // Transcription adapters.
  ['claw-file-service', ['generativelanguage.googleapis.com', 'api.openai.com']],
  // Model catalog discovery and verified weight downloads.
  ['claw-ollama-service', ['registry.ollama.com', 'huggingface.co']],
]);

export const SERVICE_EGRESS_PORT = 443;
