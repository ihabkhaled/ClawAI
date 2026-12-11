/**
 * The JSON limit of every live-service route that has no parser of its own (TD-032). The bodies are
 * short forms: the longest field is a clip description of 5,000 characters. Browser audio, video
 * chunks and the highlight worker gateway are mounted before it with their own limits.
 */
export const LIVE_JSON_BODY_LIMIT = '100kb';
