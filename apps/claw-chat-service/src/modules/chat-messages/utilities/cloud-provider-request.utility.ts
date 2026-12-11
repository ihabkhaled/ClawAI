import { GEMINI_OPENAI_COMPATIBILITY_SUFFIX } from '../../../common/constants';
import type { CloudProviderRequestBody } from '../types/execution.types';
import { buildAnthropicNativeHeaders } from './anthropic-messages-response.utility';
import { geminiGenerateContentUrl } from './gemini-model-url.utility';

// URL, headers and size of a buffered cloud provider request.

export function resolveCloudProviderUrl(
  baseUrl: string,
  model: string,
  isOllamaConnector: boolean,
  isNativeGemini: boolean,
): string {
  if (isOllamaConnector) {
    return `${baseUrl}/chat`;
  }
  if (isNativeGemini) {
    const trimmedBaseUrl = baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl;
    const nativeBaseUrl = trimmedBaseUrl.endsWith(GEMINI_OPENAI_COMPATIBILITY_SUFFIX)
      ? trimmedBaseUrl.slice(0, -GEMINI_OPENAI_COMPATIBILITY_SUFFIX.length)
      : trimmedBaseUrl;
    return geminiGenerateContentUrl(nativeBaseUrl, model);
  }
  return `${baseUrl}/chat/completions`;
}

export function countCloudRequestMessages(requestBody: CloudProviderRequestBody): number {
  return 'messages' in requestBody ? requestBody.messages.length : requestBody.contents.length;
}

// Auth headers per wire shape: Anthropic's own Messages API takes x-api-key,
// native Gemini x-goog-api-key, everything else a Bearer token.
export function cloudAuthHeaders(
  apiKey: string,
  isNativeGemini: boolean,
  isNativeAnthropic: boolean,
): Record<string, string> {
  if (isNativeAnthropic) {
    return buildAnthropicNativeHeaders(apiKey);
  }
  return isNativeGemini ? { 'x-goog-api-key': apiKey } : { Authorization: `Bearer ${apiKey}` };
}
