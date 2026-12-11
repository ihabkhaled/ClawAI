/** Express's own default, and right for every route not listed below (TD-032). */
export const JSON_BODY_LIMIT = '100kb';

/**
 * The routes that take a whole user message: up to 200,000 characters (language and modality
 * detection), 100,000 (evaluate), 50,000 (classify, evaluate-v2, evaluate-shadow) or about 180,000
 * across the playground's history. At four bytes a character that is under 1 MB.
 */
export const MESSAGE_BODY_ROUTE =
  /^\/api\/v1\/routing\/(?:evaluate(?:-v2|-shadow)?|classify|detect-language|detect-modality|playground\/analyze-semantic)\/?$/i;
export const MESSAGE_BODY_LIMIT = '1mb';

export const USER_AUTHORIZATION_PREFIX = 'Bearer ';
