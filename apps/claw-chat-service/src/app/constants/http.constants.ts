export const CHAT_REQUEST_BODY_LIMIT_BYTES = 1_048_576;

/**
 * The one path with a larger body: `POST /internal/chat/generate` carries up to 4 MiB of JPEG images
 * (about 5.3 MiB as base64) beside two prompts (a Highlight judge call's is at most 36,000 characters). Only a request that already holds the service token
 * gets this limit; every other request, and every other path, keeps the default above.
 */
export const CHAT_INTERNAL_GENERATE_PATH = '/api/v1/internal/chat/generate';
export const CHAT_INTERNAL_GENERATE_BODY_LIMIT_BYTES = 6 * 1_048_576;
export const SERVICE_AUTHORIZATION_PREFIX = 'Service ';
