import { AssistantModelRole, RouterProvider } from '../../../generated/prisma';

/** chat-service's council dials hosted Ollama and the local runtime, nothing else. */
const OLLAMA_PROVIDERS: ReadonlySet<RouterProvider> = new Set([
  RouterProvider.OLLAMA_CLOUD,
  RouterProvider.OLLAMA,
]);

/**
 * chat-service's research gate dials the same, plus Gemini as the LAST backup (2026-12-24): every walk of its list
 * reaches a Gemini entry only when each entry before it failed, so an Ollama Cloud outage (2026-12-23: every model
 * answered 429 for about 50 minutes) no longer stops live search. The platform pays that call; it is recorded.
 */
const RESEARCH_GATE_PROVIDERS: ReadonlySet<RouterProvider> = new Set([
  RouterProvider.OLLAMA_CLOUD,
  RouterProvider.OLLAMA,
  RouterProvider.GEMINI,
]);

/** research-service dials Gemini and Ollama Cloud, nothing else. */
const RESEARCH_PROVIDERS: ReadonlySet<RouterProvider> = new Set([
  RouterProvider.GEMINI,
  RouterProvider.OLLAMA_CLOUD,
]);

/**
 * Roles whose caller can dial only some providers (rules/71: offer only what can run).
 * research-service dials Gemini and Ollama Cloud for RESEARCH_VALIDATION, RESEARCH_PLANNER and RESEARCH_NOTES; chat-service speaks
 * through Gemini, xAI (GROK), OpenRouter and OpenAI (closing 2027-01-06) for TTS_VOICE, dials Ollama and Gemini for RESEARCH_GATE, and Ollama only for HARNESS_COUNCIL.
 * A role not listed takes any provider.
 */
export const ASSISTANT_ROLE_DIALABLE_PROVIDERS: ReadonlyMap<
  AssistantModelRole,
  ReadonlySet<RouterProvider>
> = new Map([
  [AssistantModelRole.HARNESS_COUNCIL, OLLAMA_PROVIDERS],
  [AssistantModelRole.RESEARCH_GATE, RESEARCH_GATE_PROVIDERS],
  [AssistantModelRole.RESEARCH_VALIDATION, RESEARCH_PROVIDERS],
  [AssistantModelRole.RESEARCH_PLANNER, RESEARCH_PROVIDERS],
  [AssistantModelRole.RESEARCH_NOTES, RESEARCH_PROVIDERS],
  [
    AssistantModelRole.TTS_VOICE,
    new Set<RouterProvider>([
      RouterProvider.GEMINI,
      RouterProvider.GROK,
      RouterProvider.OPENAI,
      RouterProvider.OPENROUTER,
    ]),
  ],
]);
export const ASSISTANT_ROLE_PROVIDER_NOT_SUPPORTED_CODE = 'ASSISTANT_MODEL_PROVIDER_NOT_SUPPORTED';
