import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities/url-guard';

import {
  AI_CALL_TIMEOUT_MS,
  AI_CONFIG_TIMEOUT_MS,
  AI_DEFAULT_BASE_URLS,
  CONNECTOR_CONFIG_PATH,
  type AiProvider,
} from './ai-alerts.constants';
import type { AiFailureCode, CallModel, ModelAnswer, ModelCall } from './ai-alerts.types';

export class ModelCallError extends Error {
  constructor(readonly code: AiFailureCode) {
    super(code);
    this.name = 'ModelCallError';
  }
}

export interface ConnectorEnv {
  connectorUrl: string | null;
  serviceToken: string | null;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

function trimSlashes(url: string): string {
  let end = url.length;
  while (end > 0 && url[end - 1] === '/') end -= 1;
  return url.slice(0, end);
}

/** Both providers are called on their OpenAI-compatible chat endpoint. */
export function chatBaseUrl(provider: AiProvider, configured: unknown): string {
  if (typeof configured !== 'string' || configured.trim() === '') {
    // eslint-disable-next-line security/detect-object-injection -- `provider` is from a closed list.
    return AI_DEFAULT_BASE_URLS[provider];
  }
  const base = trimSlashes(configured.trim());
  return provider === 'GEMINI' && !base.endsWith('/openai') ? `${base}/openai` : base;
}

async function connectorConfig(
  env: ConnectorEnv,
  provider: AiProvider,
  fetcher: typeof fetch,
): Promise<{ apiKey: string; baseUrl: string }> {
  if (env.connectorUrl === null || env.serviceToken === null) {
    throw new ModelCallError('connector-unavailable');
  }
  try {
    const url = `${env.connectorUrl}${CONNECTOR_CONFIG_PATH}?provider=${provider}`;
    const response = await fetcher(assertSafeRequestUrl(url, declaredHost(env.connectorUrl)), {
      redirect: 'error',
      headers: { Authorization: `Service ${env.serviceToken}` },
      signal: AbortSignal.timeout(AI_CONFIG_TIMEOUT_MS),
    });
    const body = asRecord(response.ok ? await response.json() : null);
    const apiKey = body['apiKey'];
    if (typeof apiKey !== 'string' || apiKey === '') {
      throw new ModelCallError('connector-unavailable');
    }
    return { apiKey, baseUrl: chatBaseUrl(provider, body['baseUrl']) };
  } catch {
    // Never pass the cause on: it can quote the URL or the reply that holds the key.
    throw new ModelCallError('connector-unavailable');
  }
}

function tokenCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
}

function readAnswer(body: unknown): ModelAnswer {
  const reply = asRecord(body);
  const choices = reply['choices'];
  const first = asRecord(Array.isArray(choices) ? choices[0] : null);
  const content = asRecord(first['message'])['content'];
  const usage = asRecord(reply['usage']);
  const input = tokenCount(usage['prompt_tokens']);
  const completion = tokenCount(usage['completion_tokens']);
  const total = tokenCount(usage['total_tokens']);
  // Some providers leave thinking tokens out of completion_tokens but bill them.
  const billed = input !== null && total !== null ? total - input : null;
  const output =
    completion === null && billed === null ? null : Math.max(completion ?? 0, billed ?? 0);
  return {
    content: typeof content === 'string' ? content : '',
    inputTokens: input,
    outputTokens: output,
  };
}

/** One chat completion with the platform's own connector key. The key is never stored or logged. */
export function createConnectorModelCaller(
  env: ConnectorEnv,
  fetcher: typeof fetch = fetch,
): CallModel {
  return async (call: ModelCall): Promise<ModelAnswer> => {
    const config = await connectorConfig(env, call.provider, fetcher);
    let response: Response;
    try {
      const url = `${config.baseUrl}/chat/completions`;
      response = await fetcher(assertSafeRequestUrl(url, declaredHost(config.baseUrl)), {
        method: 'POST',
        redirect: 'error',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${config.apiKey}` },
        body: JSON.stringify({
          model: call.model,
          stream: false,
          ...(call.provider === 'OPENAI'
            ? { max_completion_tokens: call.maxTokens }
            : { max_tokens: call.maxTokens }),
          messages: [
            { role: 'system', content: call.system },
            { role: 'user', content: call.user },
          ],
        }),
        signal: AbortSignal.timeout(AI_CALL_TIMEOUT_MS),
      });
    } catch {
      throw new ModelCallError('model-unreachable');
    }
    if (!response.ok) throw new ModelCallError('model-refused');
    return readAnswer(await response.json().catch(() => null));
  };
}
