import { AssistantModelRole, RouterProvider } from '../../../generated/prisma';

/** chat-service's research decision dials hosted Ollama and the local runtime, nothing else. */
const OLLAMA_PROVIDERS: ReadonlySet<RouterProvider> = new Set([
  RouterProvider.OLLAMA_CLOUD,
  RouterProvider.OLLAMA,
]);

/**
 * Roles whose caller can dial only some providers (rules/71: offer only what can run).
 * research-service dials Gemini and Ollama Cloud for RESEARCH_VALIDATION; chat-service speaks
 * through Gemini and OpenAI for TTS_VOICE. A role not listed takes any provider.
 */
export const ASSISTANT_ROLE_DIALABLE_PROVIDERS: ReadonlyMap<
  AssistantModelRole,
  ReadonlySet<RouterProvider>
> = new Map([
  [AssistantModelRole.HARNESS_COUNCIL, OLLAMA_PROVIDERS],
  [AssistantModelRole.RESEARCH_GATE, OLLAMA_PROVIDERS],
  [
    AssistantModelRole.RESEARCH_VALIDATION,
    new Set<RouterProvider>([RouterProvider.GEMINI, RouterProvider.OLLAMA_CLOUD]),
  ],
  [
    AssistantModelRole.TTS_VOICE,
    new Set<RouterProvider>([RouterProvider.GEMINI, RouterProvider.OPENAI]),
  ],
]);
export const ASSISTANT_ROLE_PROVIDER_NOT_SUPPORTED_CODE = 'ASSISTANT_MODEL_PROVIDER_NOT_SUPPORTED';
