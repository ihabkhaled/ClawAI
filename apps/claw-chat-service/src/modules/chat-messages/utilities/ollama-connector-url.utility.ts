import { trimTrailingSlashes } from '../../../common/utilities/trim-trailing-slashes.utility';

// Model name and base URL of the Ollama Cloud connector.

export function normalizeCloudOllamaModel(model: string): string {
  return model.trim().replace(/:cloud$/i, '');
}

export function resolveOllamaConnectorBaseUrl(
  connectorBaseUrl: string,
  fallbackBaseUrl: string,
): string {
  const trimmed = connectorBaseUrl.trim();
  if (!trimmed) {
    return fallbackBaseUrl;
  }

  const normalized = trimTrailingSlashes(trimmed);
  const isLocalhost = ['localhost', '127.0.0.1', '0.0.0.0'].some((pattern) =>
    normalized.includes(pattern),
  );
  if (isLocalhost) {
    return fallbackBaseUrl;
  }
  if (normalized.endsWith('/api')) {
    return normalized;
  }
  if (normalized.endsWith('/v1')) {
    return normalized.replace(/\/v1$/, '/api');
  }
  let hostname: string;
  try {
    const withScheme = normalized.startsWith('http') ? normalized : `https://${normalized}`;
    hostname = new URL(withScheme).hostname;
  } catch {
    hostname = '';
  }
  return hostname === 'ollama.com' || hostname.endsWith('.ollama.com')
    ? `${normalized}/api`
    : normalized;
}
