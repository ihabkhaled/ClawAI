import { HighlightModelApiStyle } from './highlight-model-api-style.enum';

/**
 * The connectors a platform-paid client of live-service can dial (Live and Highlight Studio), and the
 * request shape each one takes: cloud Ollama on its native `/api/chat`, Gemini on its
 * OpenAI-compatible `/openai` surface. A request style is never chosen by a person: it is derived
 * from the connector, here, for the admin screens, the server's save guard and the model clients
 * (rules/71). Adding a connector means teaching both clients to dial it first.
 */
export const PLATFORM_MODEL_API_STYLE_BY_CONNECTOR: ReadonlyMap<string, HighlightModelApiStyle> =
  new Map([
    ['GEMINI', HighlightModelApiStyle.OPENAI_COMPAT],
    ['OLLAMA', HighlightModelApiStyle.OLLAMA],
  ]);

/** Null when no platform-paid client can dial the connector. */
export function platformModelApiStyleFor(connector: string): HighlightModelApiStyle | null {
  return PLATFORM_MODEL_API_STYLE_BY_CONNECTOR.get(connector) ?? null;
}

/** Most models one Highlight Studio chain may hold; the admin editor and the policy schema agree. */
export const HIGHLIGHT_PLATFORM_CHAIN_MAX_MODELS = 5;
