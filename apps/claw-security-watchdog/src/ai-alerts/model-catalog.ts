import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities/url-guard';

import { AI_CONFIG_TIMEOUT_MS, CONNECTOR_VALIDATE_EXPOSED_PATH } from './ai-alerts.constants';
import type { IsModelOffered } from './ai-alerts.types';
import type { ConnectorEnv } from './connector-model-caller';

function offeredPairs(body: unknown): unknown[] | null {
  const valid = typeof body === 'object' && body !== null && 'valid' in body ? body.valid : null;
  return Array.isArray(valid) ? valid : null;
}

/**
 * Asks connector-service whether this is a chat model it offers now (exposed, active, connector
 * enabled): the server-side check of rules/71. It answers in the spelling it was asked with.
 */
export function createModelCatalogCheck(
  env: ConnectorEnv,
  fetcher: typeof fetch = fetch,
): IsModelOffered {
  return async ({ provider, model }) => {
    if (env.connectorUrl === null || env.serviceToken === null) return null;
    try {
      const url = `${env.connectorUrl}${CONNECTOR_VALIDATE_EXPOSED_PATH}`;
      const response = await fetcher(assertSafeRequestUrl(url, declaredHost(env.connectorUrl)), {
        method: 'POST',
        redirect: 'error',
        headers: {
          Authorization: `Service ${env.serviceToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ pairs: [{ provider, model }] }),
        signal: AbortSignal.timeout(AI_CONFIG_TIMEOUT_MS),
      });
      const pairs = offeredPairs(response.ok ? await response.json() : null);
      if (pairs === null) return null;
      return pairs.some((pair) => JSON.stringify(pair) === JSON.stringify({ provider, model }));
    } catch {
      return null;
    }
  };
}
