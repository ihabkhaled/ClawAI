/** Express's own default, and right for every route not listed below (TD-032). */
export const JSON_BODY_LIMIT = '100kb';

/**
 * `/ollama/generate` and `/ollama/chat`: chat-service sends a whole prompt (100,000 characters; 200,000
 * a message on chat) with the turn's images as base64 (20,000,000 characters each by the DTO, up to
 * ten). Only the service token gets this: no user client sends images here.
 */
export const INFERENCE_BODY_ROUTE = /^\/api\/v1\/ollama\/(?:generate|chat)\/?$/i;
export const INFERENCE_BODY_LIMIT = '75mb';

export const SERVICE_AUTHORIZATION_PREFIX = 'Service ';
