import {
  HIGHLIGHT_MEDIA_LOG_PATTERN,
  HIGHLIGHT_MEDIA_LOG_REPLACEMENT,
} from '../constants/highlight-delivery.constants';

/** `value` with any media token cut out of it. For URLs, referrers and messages that get logged. */
export function highlightMediaLogSafe(value: string): string {
  return value.replaceAll(HIGHLIGHT_MEDIA_LOG_PATTERN, HIGHLIGHT_MEDIA_LOG_REPLACEMENT);
}

function safeValue(value: unknown): unknown {
  return typeof value === 'string' ? highlightMediaLogSafe(value) : value;
}

/**
 * The request as the HTTP logger may keep it (`pinoHttp.serializers.req`): the token in a media
 * path is replaced in the URL, the referrer and the route parameters.
 */
export function highlightMediaSafeRequestLog(
  request: Record<string, unknown>,
): Record<string, unknown> {
  const url = safeValue(request['url']);
  const isMedia = url !== request['url'];
  const headers = request['headers'];
  return {
    ...request,
    url,
    ...(isMedia ? { params: undefined } : {}),
    ...(typeof headers === 'object' && headers !== null && 'referer' in headers
      ? { headers: { ...headers, referer: safeValue(headers.referer) } }
      : {}),
  };
}
