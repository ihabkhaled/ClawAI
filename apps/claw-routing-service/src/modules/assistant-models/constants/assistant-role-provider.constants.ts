import { AssistantModelRole, RouterProvider } from '../../../generated/prisma';

/**
 * Roles whose caller can dial only some providers (rules/71: offer only what can run).
 * research-service dials Gemini and Ollama Cloud for RESEARCH_VALIDATION. A role not listed takes
 * any provider.
 */
export const ASSISTANT_ROLE_DIALABLE_PROVIDERS: ReadonlyMap<
  AssistantModelRole,
  ReadonlySet<RouterProvider>
> = new Map([
  [
    AssistantModelRole.RESEARCH_VALIDATION,
    new Set<RouterProvider>([RouterProvider.GEMINI, RouterProvider.OLLAMA_CLOUD]),
  ],
]);
export const ASSISTANT_ROLE_PROVIDER_NOT_SUPPORTED_CODE = 'ASSISTANT_MODEL_PROVIDER_NOT_SUPPORTED';
