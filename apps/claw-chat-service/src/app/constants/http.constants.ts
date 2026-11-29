export const CHAT_REQUEST_BODY_LIMIT_BYTES = 1_048_576;

/**
 * The one path with a larger body: `POST /internal/chat/generate` carries up to 3 MB of JPEG images
 * (about 4 MB as base64) beside two prompts. Only a request that already holds the service token
 * gets this limit; every other request, and every other path, keeps the default above.
 */
export const CHAT_INTERNAL_GENERATE_PATH = '/api/v1/internal/chat/generate';
export const CHAT_INTERNAL_GENERATE_BODY_LIMIT_BYTES = 6 * 1_048_576;
export const SERVICE_AUTHORIZATION_PREFIX = 'Service ';
