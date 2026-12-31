import { fetchLogWindow } from './server-logs-window.client';
import type { WindowRead } from './evidence.types';

/** The reader of the log window, or null when the address or the service token is missing. */
export function loadWindowRead(env: NodeJS.ProcessEnv = process.env): WindowRead | null {
  const url = env['SERVER_LOGS_SERVICE_URL']?.trim() ?? '';
  const token = env['INTER_SERVICE_AUTH_TOKEN']?.trim() ?? '';
  if (url === '' || token === '') return null;
  return (query, timeoutMs) => fetchLogWindow({ url, token, timeoutMs }, query);
}
