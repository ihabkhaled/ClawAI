/** Express's own default, and right for every route not listed below (TD-032). */
export const JSON_BODY_LIMIT = '100kb';

/**
 * The OpenAI-compatible completion routes: chat-service sends the whole assembled conversation (up to
 * 200 messages of 100,000 characters by the DTO), which passes 100 kB at about 25,000 tokens of
 * context. 8 MB is about two million tokens, past any window this service runs.
 */
export const INFERENCE_BODY_ROUTE = /^\/api\/v1\/v1\/(?:chat\/completions|completions)\/?$/i;
export const INFERENCE_BODY_LIMIT = '8mb';

export const SERVICE_AUTHORIZATION_PREFIX = 'Service ';
