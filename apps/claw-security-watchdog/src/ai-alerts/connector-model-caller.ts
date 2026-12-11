import { getConnectorPreset } from '@claw/shared-utilities/connector-presets';
import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities/url-guard';

import {
  AI_BUILT_IN_BASE_URLS,
  AI_CALL_TIMEOUT_MS,
  AI_CONFIG_TIMEOUT_MS,
  AI_RESERVED_HEADERS,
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

/** The base the OpenAI-compatible `/chat/completions` hangs off, for the stored or default URL. */
export function chatBaseUrl(provider: AiProvider, configured: unknown): string {
  const stored = typeof configured === 'string' ? configured.trim() : '';
  const fallback =
    AI_BUILT_IN_BASE_URLS.get(provider) ?? getConnectorPreset(provider)?.defaultBaseUrl ?? '';
  const base = trimSlashes(stored === '' ? fallback : stored);
  if (provider === 'GEMINI') return base.endsWith('/openai') ? base : `${base}/openai`;
  // Ollama cloud is stored with its native `/api` base; its OpenAI surface is `/v1`.
  if (provider === 'OLLAMA') return `${base.replace(/\/(?:api|v1)$/u, '')}/v1`;
  return base;
}

/** The key travels only over https, to a whole URL that carries no credentials of its own. */
function isSafeToSendKeyTo(base: string): boolean {
  // `{` is a preset placeholder nobody filled in (Cloudflare without its account id).
  if (!URL.canParse(base) || base.includes('{')) return false;
  const url = new URL(base);
  return url.protocol === 'https:' && url.username === '' && url.password === '';
}

/** What the connector adds for a gateway in front of the provider, and Anthropic's workspace. */
function extraHeaders(
  provider: AiProvider,
  config: Record<string, unknown>,
): Record<string, string> {
  const headers = Object.entries(asRecord(config['gatewayHeaders']))
    .map(([name, value]): [string, unknown] => [name.toLowerCase(), value])
    .filter(
      (entry): entry is [string, string] =>
        typeof entry[1] === 'string' && !AI_RESERVED_HEADERS.has(entry[0]),
    );
  const workspaceId = config['workspaceId'];
  if (provider === 'ANTHROPIC' && typeof workspaceId === 'string' && workspaceId.trim() !== '') {
    headers.push(['anthropic-workspace-id', workspaceId.trim()]);
  }
  return Object.fromEntries(headers);
}

interface ProviderTarget {
  apiKey: string;
  baseUrl: string;
  headers: Record<string, string>;
}

async function connectorConfig(
  env: ConnectorEnv,
  provider: AiProvider,
  fetcher: typeof fetch,
): Promise<ProviderTarget> {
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
    const baseUrl = chatBaseUrl(provider, body['baseUrl']);
    // Refused here, before anything is built that carries the key.
    if (!isSafeToSendKeyTo(baseUrl)) throw new ModelCallError('connector-unavailable');
    return { apiKey, baseUrl, headers: extraHeaders(provider, body) };
  } catch {
    // Never pass the cause on: it can quote the URL or the reply that holds the key.
    throw new ModelCallError('connector-unavailable');
  }
}

function readAnswer(body: unknown): ModelAnswer {
  const choices = asRecord(body)['choices'];
  const first = asRecord(Array.isArray(choices) ? choices[0] : null);
  const content = asRecord(first['message'])['content'];
  return { content: typeof content === 'string' ? content : '' };
}

/** Gemini's catalogue stores ids as `models/<name>`; its OpenAI surface takes the bare name. */
function providerModelId(call: ModelCall): string {
  return call.provider === 'GEMINI' ? call.model.replace(/^models\//u, '') : call.model;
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
        headers: {
          ...config.headers,
          'content-type': 'application/json',
          authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          model: providerModelId(call),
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
